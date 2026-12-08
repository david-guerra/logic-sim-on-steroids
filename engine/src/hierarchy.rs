use crate::netlist::{
    validate_id, validate_sheet_size, Compiled, Component, ComponentNode, Kind, Signal, Wire,
};
use serde::{
    de::{Error, MapAccess, Visitor},
    Deserialize, Deserializer,
};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt;

const MAX_COMPONENTS: usize = 1024;
const MAX_WIRES: usize = 2048;

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ResolvedNetlist {
    root: Sheet,
    root_id: Option<String>,
    #[serde(deserialize_with = "read_definitions")]
    definitions: HashMap<String, Sheet>,
}

fn read_definitions<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<HashMap<String, Sheet>, D::Error> {
    struct Definitions;

    impl<'de> Visitor<'de> for Definitions {
        type Value = HashMap<String, Sheet>;

        fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
            formatter.write_str("saved circuit definitions keyed by ID")
        }

        fn visit_map<A: MapAccess<'de>>(self, mut entries: A) -> Result<Self::Value, A::Error> {
            let mut definitions = HashMap::new();
            while let Some(id) = entries.next_key::<String>()? {
                let sheet = entries
                    .next_value()
                    .map_err(|error| A::Error::custom(format!("saved circuit {id:?}: {error}")))?;
                definitions.insert(id, sheet);
            }
            Ok(definitions)
        }
    }

    deserializer.deserialize_map(Definitions)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Sheet {
    components: Vec<Part>,
    wires: Vec<Wire>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Part {
    Primitive(Component),
    Linked(Placement),
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Placement {
    id: String,
    #[serde(rename = "type")]
    _kind: PlacementKind,
    circuit_id: String,
}

#[derive(Deserialize)]
enum PlacementKind {
    #[serde(rename = "SUBCIRCUIT")]
    Subcircuit,
}

struct PartPins<'a> {
    node: Option<usize>,
    inputs: HashMap<&'a str, (usize, usize)>,
    outputs: HashMap<&'a str, usize>,
}

struct Frame<'a> {
    sheet: &'a Sheet,
    placement: Option<&'a Placement>,
    path: String,
    next_part: usize,
    parts: HashMap<&'a str, PartPins<'a>>,
}

struct Compiler<'a> {
    definitions: &'a HashMap<String, Sheet>,
    active: HashSet<&'a str>,
    components: usize,
    wires: usize,
    nodes: Vec<ComponentNode>,
}

impl ResolvedNetlist {
    pub(crate) fn compile(&self) -> Result<Compiled, String> {
        let mut compiler = Compiler {
            definitions: &self.definitions,
            active: self.root_id.as_deref().into_iter().collect(),
            components: 0,
            wires: 0,
            nodes: Vec::new(),
        };
        let root = compiler.expand(&self.root)?;
        let mut ids = HashMap::new();
        let mut pin_outputs = BTreeMap::new();
        for (id, pins) in root {
            if let Some(node) = pins.node {
                ids.insert(id.to_owned(), node);
            } else {
                for (pin, node) in pins.outputs {
                    pin_outputs.insert(format!("{id}.{pin}"), node);
                }
            }
        }
        Compiled::new(compiler.nodes, ids, pin_outputs)
    }
}

impl<'a> Compiler<'a> {
    fn frame(
        &mut self,
        sheet: &'a Sheet,
        placement: Option<&'a Placement>,
        path: String,
    ) -> Result<Frame<'a>, String> {
        validate_sheet_size(sheet.components.len(), sheet.wires.len())
            .map_err(|error| format!("{path}{error}"))?;
        self.components += sheet.components.len();
        self.wires += sheet.wires.len();
        if self.wires > MAX_WIRES {
            return Err("expanded circuit exceeds 2,048 wires".into());
        }
        if self.components > MAX_COMPONENTS {
            return Err("expanded circuit exceeds 1,024 components".into());
        }
        Ok(Frame {
            sheet,
            placement,
            path,
            next_part: 0,
            parts: HashMap::new(),
        })
    }

    fn expand(&mut self, root: &'a Sheet) -> Result<HashMap<&'a str, PartPins<'a>>, String> {
        let mut stack = vec![self.frame(root, None, String::new())?];
        loop {
            let frame = stack
                .last_mut()
                .expect("root frame stays until expansion completes");
            let Some(part) = frame.sheet.components.get(frame.next_part) else {
                let frame = stack.pop().unwrap();
                self.connect(&frame)?;
                let Some(placement) = frame.placement else {
                    return Ok(frame.parts);
                };
                self.active.remove(placement.circuit_id.as_str());
                let parent = stack.last_mut().expect("placement has a parent frame");
                parent
                    .parts
                    .insert(placement.id.as_str(), frame.boundary_pins());
                continue;
            };

            frame.next_part += 1;
            let id = match part {
                Part::Primitive(part) => part.id.as_str(),
                Part::Linked(part) => part.id.as_str(),
            };
            validate_id(id).map_err(|error| format!("{}{error}", frame.path))?;
            let location = format!("{}{id}", frame.path);
            if frame.parts.contains_key(id) {
                return Err(format!("duplicate component ID {location:?}"));
            }
            match part {
                Part::Primitive(part) => {
                    let pins = self.primitive(part, location, frame.placement.is_some())?;
                    frame.parts.insert(id, pins);
                }
                Part::Linked(placement) => {
                    let id = placement.circuit_id.as_str();
                    if !self.active.insert(id) {
                        return Err(format!(
                            "recursive subcircuit reference {id:?} at {location}"
                        ));
                    }
                    let sheet = self.definitions.get(id).ok_or_else(|| {
                        format!("missing saved circuit {id:?} for subcircuit {location}")
                    })?;
                    stack.push(self.frame(sheet, Some(placement), format!("{location}/"))?);
                }
            }
        }
    }

    fn connect(&mut self, frame: &Frame<'_>) -> Result<(), String> {
        let Frame {
            sheet, path, parts, ..
        } = frame;
        for (index, wire) in sheet.wires.iter().enumerate() {
            let from = &wire.from;
            let to = &wire.to;
            let source = parts
                .get(from.component.as_str())
                .ok_or_else(|| {
                    format!(
                        "wire {index} from: unknown component {path}{}",
                        from.component
                    )
                })?
                .outputs
                .get(from.pin.as_str())
                .ok_or_else(|| {
                    format!(
                        "wire {index}: invalid output pin {path}{}.{}",
                        from.component, from.pin
                    )
                })?;
            let &(target, slot) = parts
                .get(to.component.as_str())
                .ok_or_else(|| {
                    format!("wire {index} to: unknown component {path}{}", to.component)
                })?
                .inputs
                .get(to.pin.as_str())
                .ok_or_else(|| {
                    format!(
                        "wire {index}: invalid input pin {path}{}.{}",
                        to.component, to.pin
                    )
                })?;
            if self.nodes[target].sources[slot].replace(*source).is_some() {
                return Err(format!(
                    "wire {index}: multiple drivers for {path}{}.{}",
                    to.component, to.pin
                ));
            }
        }
        Ok(())
    }

    fn primitive(
        &mut self,
        part: &Component,
        location: String,
        linked: bool,
    ) -> Result<PartPins<'a>, String> {
        let index = self.nodes.len();
        let kind = part.kind;
        let mut node = ComponentNode::new(location, kind, part.initial)?;
        if linked {
            match kind {
                Kind::Clock | Kind::Dff => {
                    return Err(format!(
                        "subcircuit component {:?}: referenced circuits must be combinational",
                        node.id
                    ));
                }
                // A boundary input takes the parent's value, including X when unconnected.
                Kind::Input | Kind::Output => {
                    node.kind = Kind::PassThrough;
                    node.initial = Signal::Unknown;
                }
                _ => {}
            }
        }
        self.nodes.push(node);
        Ok(PartPins {
            node: Some(index),
            inputs: kind
                .input_pins()
                .iter()
                .enumerate()
                .map(|(slot, &pin)| (pin, (index, slot)))
                .collect(),
            outputs: kind
                .output_pin()
                .map(|pin| (pin, index))
                .into_iter()
                .collect(),
        })
    }
}

impl<'a> Frame<'a> {
    fn boundary_pins(&self) -> PartPins<'a> {
        let mut pins = PartPins {
            node: None,
            inputs: HashMap::new(),
            outputs: HashMap::new(),
        };
        for part in &self.sheet.components {
            if let Part::Primitive(part) = part {
                let index = self.parts[part.id.as_str()]
                    .node
                    .expect("primitive has a simulation node");
                match part.kind {
                    Kind::Input => {
                        pins.inputs.insert(part.id.as_str(), (index, 0));
                    }
                    Kind::Output => {
                        pins.outputs.insert(part.id.as_str(), index);
                    }
                    _ => {}
                }
            }
        }
        pins
    }
}
