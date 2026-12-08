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

#[cfg(target_arch = "wasm32")]
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct InspectableNetlist {
    root: Sheet,
    root_id: Option<String>,
    definitions: HashMap<String, serde_json::Value>,
}

#[cfg(target_arch = "wasm32")]
impl InspectableNetlist {
    pub(crate) fn problems(self) -> Vec<String> {
        let netlist = ResolvedNetlist {
            root: self.root,
            root_id: self.root_id,
            // A malformed definition must not prevent inspection of the other branches.
            definitions: self
                .definitions
                .into_iter()
                .filter_map(|(id, value)| {
                    serde_json::from_value(value).ok().map(|sheet| (id, sheet))
                })
                .collect(),
        };
        let mut compiler = netlist.compiler(Some(Vec::new()));
        let expanded = compiler.expand(&netlist.root);
        let mut problems = compiler.problems.unwrap();
        match expanded {
            Ok(_) => problems.extend(crate::netlist::cycle_problems(&compiler.nodes)),
            Err(error) => problems.push(error), // Expansion stops at the size limit.
        }
        problems
    }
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
    problems: Option<Vec<String>>,
}

impl ResolvedNetlist {
    fn compiler(&self, problems: Option<Vec<String>>) -> Compiler<'_> {
        Compiler {
            definitions: &self.definitions,
            active: self.root_id.as_deref().into_iter().collect(),
            components: 0,
            wires: 0,
            nodes: Vec::new(),
            problems,
        }
    }

    pub(crate) fn compile(&self) -> Result<Compiled, String> {
        let mut compiler = self.compiler(None);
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
    fn report(&mut self, problem: String) -> Result<(), String> {
        if let Some(problems) = &mut self.problems {
            problems.push(problem);
            Ok(())
        } else {
            Err(problem)
        }
    }

    fn frame(
        &mut self,
        sheet: &'a Sheet,
        placement: Option<&'a Placement>,
        path: String,
    ) -> Result<Option<Frame<'a>>, String> {
        if let Err(error) = validate_sheet_size(sheet.components.len(), sheet.wires.len()) {
            self.report(format!("{path}{error}"))?;
            return Ok(None);
        }
        self.components += sheet.components.len();
        self.wires += sheet.wires.len();
        if self.wires > MAX_WIRES {
            return Err("expanded circuit exceeds 2,048 wires".into());
        }
        if self.components > MAX_COMPONENTS {
            return Err("expanded circuit exceeds 1,024 components".into());
        }
        Ok(Some(Frame {
            sheet,
            placement,
            path,
            next_part: 0,
            parts: HashMap::new(),
        }))
    }

    fn expand(&mut self, root: &'a Sheet) -> Result<HashMap<&'a str, PartPins<'a>>, String> {
        let Some(root) = self.frame(root, None, String::new())? else {
            return Ok(HashMap::new());
        };
        let mut stack = vec![root];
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
            if let Err(error) = validate_id(id) {
                self.report(format!("{}{error}", frame.path))?;
                continue;
            }
            let location = format!("{}{id}", frame.path);
            if frame.parts.contains_key(id) {
                self.report(format!("duplicate component ID {location:?}"))?;
                continue;
            }
            match part {
                Part::Primitive(part) => {
                    match self.primitive(part, location, frame.placement.is_some()) {
                        Ok(pins) => {
                            frame.parts.insert(id, pins);
                        }
                        Err(error) => self.report(error)?,
                    }
                }
                Part::Linked(placement) => {
                    let id = placement.circuit_id.as_str();
                    if self.active.contains(id) {
                        self.report(format!(
                            "recursive subcircuit reference {id:?} at {location}"
                        ))?;
                        continue;
                    }
                    let Some(sheet) = self.definitions.get(id) else {
                        self.report(format!(
                            "missing saved circuit {id:?} for subcircuit {location}"
                        ))?;
                        continue;
                    };
                    if let Some(child) =
                        self.frame(sheet, Some(placement), format!("{location}/"))?
                    {
                        self.active.insert(id);
                        stack.push(child);
                    }
                }
            }
        }
    }

    fn connect(&mut self, frame: &Frame<'_>) -> Result<(), String> {
        for (index, wire) in frame.sheet.wires.iter().enumerate() {
            self.connect_wire(frame, index, wire)?;
        }
        Ok(())
    }

    fn check_endpoint<T>(&mut self, endpoint: Result<T, String>) -> Result<Option<T>, String> {
        match endpoint {
            Ok(pin) => Ok(Some(pin)),
            Err(error) => {
                self.report(error)?;
                Ok(None)
            }
        }
    }

    fn connect_wire(&mut self, frame: &Frame<'_>, index: usize, wire: &Wire) -> Result<(), String> {
        let Frame { path, parts, .. } = frame;
        let from = &wire.from;
        let to = &wire.to;
        let source = self.check_endpoint(
            parts
                .get(from.component.as_str())
                .ok_or_else(|| {
                    format!(
                        "wire {index} from: unknown component {path}{}",
                        from.component
                    )
                })
                .and_then(|pins| {
                    pins.outputs.get(from.pin.as_str()).copied().ok_or_else(|| {
                        format!(
                            "wire {index}: invalid output pin {path}{}.{}",
                            from.component, from.pin
                        )
                    })
                }),
        )?;
        let destination = self.check_endpoint(
            parts
                .get(to.component.as_str())
                .ok_or_else(|| format!("wire {index} to: unknown component {path}{}", to.component))
                .and_then(|pins| {
                    pins.inputs.get(to.pin.as_str()).copied().ok_or_else(|| {
                        format!(
                            "wire {index}: invalid input pin {path}{}.{}",
                            to.component, to.pin
                        )
                    })
                }),
        )?;
        let (Some(source), Some((target, slot))) = (source, destination) else {
            return Ok(());
        };
        if self.nodes[target].sources[slot].is_some() {
            return self.report(format!(
                "wire {index}: multiple drivers for {path}{}.{}",
                to.component, to.pin
            ));
        }
        self.nodes[target].sources[slot] = Some(source);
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
                let Some(index) = self.parts.get(part.id.as_str()).and_then(|pins| pins.node)
                else {
                    continue;
                };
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
