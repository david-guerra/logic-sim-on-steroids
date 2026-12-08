use crate::hierarchy::ResolvedNetlist;
use crate::netlist::{Compiled, Kind, Netlist, Signal};
use serde::Serialize;
use std::collections::BTreeMap;

const MAX_EDGE_ROUNDS: usize = 256;

pub struct Simulator {
    circuit: Compiled,
    signals: Vec<Signal>,
    previous_clocks: Vec<Signal>,
}

#[derive(Debug, Serialize)]
pub struct Snapshot {
    pub outputs: BTreeMap<String, Signal>,
    pub signals: BTreeMap<String, Signal>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub pin_signals: BTreeMap<String, Signal>,
}

impl Simulator {
    pub fn new(netlist: Netlist) -> Result<Self, String> {
        Ok(Self::start(netlist.compile()?))
    }

    pub fn from_resolved(hierarchy: ResolvedNetlist) -> Result<Self, String> {
        Ok(Self::start(hierarchy.compile()?))
    }

    #[cfg(target_arch = "wasm32")]
    pub(crate) fn same_graph(&self, other: &Self) -> bool {
        self.circuit.same_graph(&other.circuit)
    }

    fn start(circuit: Compiled) -> Self {
        let signals = circuit.nodes.iter().map(|node| node.initial).collect();
        let mut sim = Self {
            circuit,
            signals,
            previous_clocks: Vec::new(),
        };
        sim.settle();
        sim.previous_clocks = sim
            .circuit
            .flip_flops
            .iter()
            .map(|&index| sim.read(index, 1))
            .collect();
        sim
    }

    pub fn update(
        &mut self,
        updates: &BTreeMap<String, Signal>,
        advance_clock: bool,
    ) -> Result<Snapshot, String> {
        for id in updates.keys() {
            let index = self
                .circuit
                .ids
                .get(id)
                .ok_or_else(|| format!("unknown INPUT {id:?}"))?;
            if self.circuit.nodes[*index].kind != Kind::Input {
                return Err(format!("component {id:?} is not an INPUT"));
            }
        }
        let saved_signals = self.signals.clone();
        let saved_clocks = self.previous_clocks.clone();
        for (id, value) in updates {
            self.signals[self.circuit.ids[id]] = *value;
        }
        if advance_clock {
            for (index, node) in self.circuit.nodes.iter().enumerate() {
                if node.kind == Kind::Clock {
                    self.signals[index] = invert(self.signals[index]);
                }
            }
        }

        for _ in 0..MAX_EDGE_ROUNDS {
            self.settle();
            if !self.sample_flip_flops() {
                return Ok(self.snapshot());
            }
        }

        self.signals = saved_signals;
        self.previous_clocks = saved_clocks;
        Err("circuit did not stabilize after 256 rounds of flip-flop sampling".into())
    }

    fn sample_flip_flops(&mut self) -> bool {
        let mut samples = Vec::new();
        for (slot, &index) in self.circuit.flip_flops.iter().enumerate() {
            let clock = self.read(index, 1);
            if self.previous_clocks[slot] == Signal::Zero && clock == Signal::One {
                let value = self.read(index, 0);
                if self.signals[index] != value {
                    samples.push((index, value));
                }
            }
            self.previous_clocks[slot] = clock;
        }
        let changed = !samples.is_empty();
        for (index, value) in samples {
            self.signals[index] = value;
        }
        changed
    }

    pub fn snapshot(&self) -> Snapshot {
        let mut outputs = BTreeMap::new();
        let mut signals = BTreeMap::new();
        for (id, &index) in &self.circuit.ids {
            let node = &self.circuit.nodes[index];
            let value = if node.kind == Kind::Output {
                self.read(index, 0)
            } else {
                self.signals[index]
            };
            signals.insert(id.clone(), value);
            if node.kind == Kind::Output {
                outputs.insert(id.clone(), value);
            }
        }
        let pin_signals = self
            .circuit
            .pin_outputs
            .iter()
            .map(|(pin, &index)| (pin.clone(), self.signals[index]))
            .collect();
        Snapshot {
            outputs,
            signals,
            pin_signals,
        }
    }

    fn read(&self, index: usize, pin: usize) -> Signal {
        self.circuit.nodes[index].sources[pin]
            .map_or(Signal::Unknown, |source| self.signals[source])
    }

    fn settle(&mut self) {
        for &index in &self.circuit.gates {
            self.signals[index] = gate(
                self.circuit.nodes[index].kind,
                self.read(index, 0),
                self.read(index, 1),
            );
        }
    }
}

fn invert(signal: Signal) -> Signal {
    match signal {
        Signal::Zero => Signal::One,
        Signal::One => Signal::Zero,
        Signal::Unknown => Signal::Unknown,
    }
}

fn gate(kind: Kind, a: Signal, b: Signal) -> Signal {
    use Signal::{One, Unknown, Zero};
    match kind {
        Kind::And | Kind::Nand => {
            let result = match (a, b) {
                (Zero, _) | (_, Zero) => Zero,
                (One, One) => One,
                _ => Unknown,
            };
            if kind == Kind::Nand {
                invert(result)
            } else {
                result
            }
        }
        Kind::Or | Kind::Nor => {
            let result = match (a, b) {
                (One, _) | (_, One) => One,
                (Zero, Zero) => Zero,
                _ => Unknown,
            };
            if kind == Kind::Nor {
                invert(result)
            } else {
                result
            }
        }
        Kind::Not => invert(a),
        Kind::PassThrough => a,
        Kind::Xor => match (a, b) {
            (Unknown, _) | (_, Unknown) => Unknown,
            _ if a == b => Zero,
            _ => One,
        },
        _ => unreachable!("only combinational gates are sorted for evaluation"),
    }
}
