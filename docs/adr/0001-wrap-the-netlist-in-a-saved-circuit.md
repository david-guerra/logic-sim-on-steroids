# Wrap the netlist in a saved circuit

A saved circuit is one versioned JSON file containing a stable circuit ID, the existing netlist, and component positions keyed by component ID. Keeping layout and identity alongside the netlist makes the file portable and lets the browser and MCP share it while existing `simulate` and `show_circuit` calls continue to accept a bare netlist.

Declared initial signals belong to the netlist. Reopening restores the layout and starts a fresh simulation from those declarations. Live input values, clock and flip-flop state, and test runs stay outside the file.
