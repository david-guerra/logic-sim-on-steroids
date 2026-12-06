use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(try_from = "SignalValue", into = "SignalValue")]
pub enum Signal {
    Zero,
    One,
    #[default]
    Unknown,
}

#[derive(Deserialize, Serialize)]
#[serde(untagged)]
enum SignalValue {
    Bit(u8),
    Text(String),
}

impl TryFrom<SignalValue> for Signal {
    type Error = &'static str;

    fn try_from(value: SignalValue) -> Result<Self, Self::Error> {
        match value {
            SignalValue::Bit(0) => Ok(Self::Zero),
            SignalValue::Bit(1) => Ok(Self::One),
            SignalValue::Text(text) if text == "X" => Ok(Self::Unknown),
            _ => Err("expected signal 0, 1, or \"X\""),
        }
    }
}

impl From<Signal> for SignalValue {
    fn from(value: Signal) -> Self {
        match value {
            Signal::Zero => Self::Bit(0),
            Signal::One => Self::Bit(1),
            Signal::Unknown => Self::Text("X".into()),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub(crate) enum Kind {
    Input,
    Output,
    And,
    Or,
    Not,
    Xor,
    Nand,
    Nor,
    Dff,
    Clock,
}

impl Kind {
    fn input_pins(self) -> &'static [&'static str] {
        match self {
            Self::Input | Self::Clock => &[],
            Self::Not | Self::Output => &["in"],
            Self::Dff => &["d", "clk"],
            _ => &["a", "b"],
        }
    }

    fn output_pin(self) -> Option<&'static str> {
        match self {
            Self::Output => None,
            Self::Dff => Some("q"),
            _ => Some("out"),
        }
    }

    fn is_gate(self) -> bool {
        matches!(
            self,
            Self::And | Self::Or | Self::Not | Self::Xor | Self::Nand | Self::Nor
        )
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Component {
    id: String,
    #[serde(rename = "type")]
    kind: Kind,
    #[serde(default, deserialize_with = "present_signal")]
    initial: Option<Signal>,
}

fn present_signal<'de, D: serde::Deserializer<'de>>(
    decoder: D,
) -> Result<Option<Signal>, D::Error> {
    Signal::deserialize(decoder).map(Some)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Endpoint {
    component: String,
    pin: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Wire {
    from: Endpoint,
    to: Endpoint,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Netlist {
    components: Vec<Component>,
    wires: Vec<Wire>,
}

pub(crate) struct ComponentNode {
    pub id: String,
    pub kind: Kind,
    pub initial: Signal,
    pub sources: [Option<usize>; 2],
}

pub(crate) struct Compiled {
    pub nodes: Vec<ComponentNode>,
    pub ids: HashMap<String, usize>,
    pub gates: Vec<usize>,
    pub flip_flops: Vec<usize>,
}

fn valid_id(id: &str) -> bool {
    let mut bytes = id.bytes();
    id.len() <= 32
        && bytes.next().is_some_and(|byte| byte.is_ascii_alphabetic())
        && bytes.all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

impl Netlist {
    pub(crate) fn compile(self) -> Result<Compiled, String> {
        if !(1..=128).contains(&self.components.len()) || self.wires.len() > 256 {
            return Err("a circuit needs 1–128 components and at most 256 wires".into());
        }

        let mut ids = HashMap::new();
        let mut nodes = Vec::new();
        let mut flip_flops = Vec::new();
        for (index, Component { id, kind, initial }) in self.components.into_iter().enumerate() {
            if !valid_id(&id) {
                return Err(format!("invalid component ID {id:?}: use a letter followed by up to 31 letters, digits, underscores, or hyphens"));
            }
            if ids.insert(id.clone(), index).is_some() {
                return Err(format!("duplicate component ID {id:?}"));
            }
            if initial.is_some() && !matches!(kind, Kind::Input | Kind::Dff) {
                return Err(format!(
                    "component {id:?}: only INPUT and DFF support initial"
                ));
            }
            if kind == Kind::Dff {
                flip_flops.push(index);
            }
            let default = if kind == Kind::Clock {
                Signal::Zero
            } else {
                Signal::Unknown
            };
            nodes.push(ComponentNode {
                id,
                kind,
                initial: initial.unwrap_or(default),
                sources: [None; 2],
            });
        }

        let mut outgoing = vec![Vec::new(); nodes.len()];
        let mut indegree = vec![0; nodes.len()];
        for (index, Wire { from, to }) in self.wires.into_iter().enumerate() {
            let from_id = *ids.get(&from.component).ok_or_else(|| {
                format!("wire {index} from: unknown component {:?}", from.component)
            })?;
            let to_id = *ids
                .get(&to.component)
                .ok_or_else(|| format!("wire {index} to: unknown component {:?}", to.component))?;
            if nodes[from_id].kind.output_pin() != Some(&from.pin) {
                return Err(format!(
                    "wire {index}: invalid output pin {}.{}",
                    from.component, from.pin
                ));
            }
            let slot = nodes[to_id]
                .kind
                .input_pins()
                .iter()
                .position(|pin| *pin == to.pin)
                .ok_or_else(|| {
                    format!(
                        "wire {index}: invalid input pin {}.{}",
                        to.component, to.pin
                    )
                })?;
            if nodes[to_id].sources[slot].replace(from_id).is_some() {
                return Err(format!(
                    "wire {index}: multiple drivers for {}.{}",
                    to.component, to.pin
                ));
            }
            if nodes[from_id].kind.is_gate() && nodes[to_id].kind.is_gate() {
                outgoing[from_id].push(to_id);
                indegree[to_id] += 1;
            }
        }

        let mut ready: VecDeque<_> = (0..nodes.len())
            .filter(|&index| nodes[index].kind.is_gate() && indegree[index] == 0)
            .collect();
        let mut gates = Vec::new();
        while let Some(index) = ready.pop_front() {
            gates.push(index);
            for &next in &outgoing[index] {
                indegree[next] -= 1;
                if indegree[next] == 0 {
                    ready.push_back(next);
                }
            }
        }
        if let Some(index) = indegree.iter().position(|&count| count > 0) {
            return Err(format!(
                "combinational cycle at or upstream of {:?}; feedback must pass through a DFF",
                nodes[index].id
            ));
        }
        Ok(Compiled {
            nodes,
            ids,
            gates,
            flip_flops,
        })
    }
}
