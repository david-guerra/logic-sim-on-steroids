# Product scope

LogicSimOnSteroids is an open-source logic circuit editor that runs locally in the browser. People can draw, wire, save, reopen, and simulate circuits. MCP clients can create, inspect, edit, and test the same saved circuits. The editor runs the Rust simulator as WebAssembly for immediate feedback.

## What exists today

V1 provides three-state simulation, a validated JSON netlist, a local stdio MCP server, and an interactive in-chat viewer. `simulate` runs a netlist through an input sequence, and `show_circuit` opens a circuit where users can toggle inputs and step clocks. These remain supported as the editor grows.

## Roadmap

1. **Browser editing and simulation.** Place components, connect pins, and change wiring. Toggle inputs and step clocks to see wire and output values update immediately.
2. **Local saved circuits.** Save and reopen a circuit with its layout. Give each saved circuit a stable identity so the browser and MCP can refer to the same circuit. Preserve unsaved browser edits when an MCP change conflicts with them.
3. **MCP editing and testing.** Create, inspect, and make targeted changes to saved circuits. Test a circuit against input sequences and expected outputs, with a trace that shows which expectations failed.

The first end-to-end milestone is a half adder a user can build in the browser, save and reopen, then edit and test through MCP against the same saved circuit.

See the [first browser editor milestone](superpowers/specs/2026-12-06-browser-editor-milestone-design.md) for the agreed workflow and acceptance criteria.

## Design and contributor priorities

- Keep the simulation engine independent of storage and UI. Use the same validation rules at browser and MCP entry points.
- Give modules and functions names that describe what they do. Keep the path from an editor action or tool call to the circuit change easy to follow.
- Document changes to the netlist format, saved circuit format, and MCP tools so contributors can see what callers and existing circuits rely on.
- Add focused tests that show expected behavior using recognizable circuits and input sequences. Keep the README’s local setup and test commands current.
