mod netlist;
mod simulation;

pub use netlist::{Netlist, Signal};
pub use simulation::{Simulator, Snapshot};

#[cfg(test)]
mod tests;
#[cfg(target_arch = "wasm32")]
mod wasm;
