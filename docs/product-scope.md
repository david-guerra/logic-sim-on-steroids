# Product scope

LogicSimOnSteroids is an open-source logic circuit editor that runs locally in the browser. People can draw, wire, save, reopen, and simulate circuits. MCP clients can list, inspect, and test the same saved circuits, and rewire them one wire at a time. The editor runs the Rust simulator as WebAssembly for immediate feedback.

## What exists today

V1 provides three-state simulation, a validated JSON netlist, a local stdio MCP server, and an interactive in-chat viewer. `simulate` runs a netlist through an input sequence, and `show_circuit` opens a circuit where users can toggle inputs and step clocks. These remain supported as the editor grows.

The standalone browser editor on GitHub Pages places, names, wires, and removes components on the canvas and simulates the circuit as it changes. A local companion saves circuits to a folder the user chooses. Saved circuits can be placed inside other circuits, wires can carry buses of up to 8 bits, and clocked circuits can be stepped or played.

Paired with that companion, MCP clients can `list_circuits`, `inspect_circuit`, `replace_wire_driver` (change what drives one existing wire), and `test_circuit`. They cannot create a saved circuit yet.

## Roadmap

Items 1, 2 and 4 are built. The rest of item 3 and further growth under item 5 are open.

1. **Browser editing and simulation.** Place components, connect pins, and change wiring. Toggle inputs and step clocks to see wire and output values update immediately.
2. **Local saved circuits.** Save and reopen a circuit with its layout. Give each saved circuit a stable identity so the browser and MCP can refer to the same circuit. Preserve unsaved browser edits when an MCP change conflicts with them.
3. **MCP editing and testing.** Inspect saved circuits and make targeted changes to them. Test a circuit against input sequences and expected outputs, with a trace that shows which expectations failed. Not built yet: creating saved circuits through MCP, and changes other than replacing one wire's driver.
4. **Subcircuits and buses.** Reuse a circuit inside another one, with its inputs and outputs as pins, and carry multi-bit values on buses. This is how larger designs such as an ALU or a register file stay buildable. Subcircuits stay linked to their saved circuit, so a fix reaches every placement. See [the subcircuit decision](adr/0006-link-subcircuits-to-their-saved-circuit.md).
5. **CPU-scale circuits.** Raise the netlist limits, keep the editor responsive while a large circuit runs, and draw dense sheets smoothly, so a user can build and run a simple CPU. The shipped 4-bit CPU runs today, with up to 256 components and 512 wires per circuit.

The first end-to-end milestone delivered a half adder a user can build in the browser, save and reopen, then edit and test through MCP against the same saved circuit. See the [Milestone 1 design](superpowers/specs/2026-12-06-browser-editor-milestone-design.md).

Milestone 2 added browser authoring for sequential circuits, manual clock stepping, and simulation reset. A user can build a 2-bit counter, save and reopen it, and verify the same saved circuit through MCP. See the [Milestone 2 design](superpowers/specs/2026-12-07-browser-sequential-circuits-design.md) and [tracking issue #10](https://github.com/david-guerra/logic-sim-on-steroids/issues/10).

Milestone 3 let a user build a 4-bit adder from four linked placements of a saved full adder, test it through MCP, and reuse it in another saved circuit. See the [Milestone 3 design](superpowers/specs/2026-12-07-linked-subcircuit-adder-design.md) and [tracking issue #11](https://github.com/david-guerra/logic-sim-on-steroids/issues/11).

Milestone 4 added buses, starting with a multi-bit input and output connected by one wire. A user can build a 4-bit ADD and AND ALU, place it in another saved circuit with bus pins, and test it through MCP. See the [Milestone 4 design](superpowers/specs/2026-12-08-bus-alu-milestone-design.md).

Milestone 5 let a user open a saved 4-bit CPU, step through its program, and run it with Play/Pause. The same saved circuit can be verified through MCP. The CPU and a dense sheet were used to measure editor responsiveness and set the circuit limits. See the [Milestone 5 design](superpowers/specs/2026-12-08-cpu-playback-milestone-design.md).

See [the React interface decision](adr/0004-build-the-editor-interface-with-react.md) and [the renderer decision](adr/0005-draw-circuits-through-a-replaceable-renderer.md) for the editor architecture.

## Settled for now

These are decided. Don't reopen them as part of other work.

- **Wire routing.** Wires are routed automatically, and saved circuits store connections only, because MCP agents write connections without shapes. The router is frozen, so fix a crowded area by moving parts. Stored wire shapes may come much later.
- **Rotation is postponed.** Positions are strictly `{x, y}`, so rotation needs a format change and an ADR first.
- **Wiring differs from the [approved mockup](research/hybrid-workspace.html) on purpose.** A click on a connected input picks up its wire end. A wire drawn from an input can end on another wire. A part attached from a wire released on empty canvas lines up with the row when it is close.
- **Blue means selected or highlighted.** Inputs are drawn in ink, not in the mockup's blue. Wires with an unknown value are neutral dashes, and only the `X` itself takes the warm tone.
- **Make independent copies one circuit.** The mockup copies every circuit on the followed path. The editor copies only the open one and changes the link in its parent. See [the subcircuit decision](adr/0006-link-subcircuits-to-their-saved-circuit.md).
- **Accepted gaps.** Screen readers don't hear a focused pin's live value, and there is no keyboard way to attach a part from a wire released on empty canvas.

## Design and contributor priorities

- Keep the simulation engine independent of storage and UI. Use the same validation rules at browser and MCP entry points.
- Give modules and functions names that describe what they do. Keep the path from an editor action or tool call to the circuit change easy to follow.
- Keep the editor's circuit model independent of the UI framework and the renderer, so a faster renderer can replace the SVG one without rewriting the editor.
- Keep the editor restrained, with neutral surfaces and the circuit drawing given the strongest contrast. Reserve one accent color for selection, tool focus, and other interaction states. Signal values may use color as a secondary cue, but they must read through line weight, dashes, and `0`/`1`/`X` labels so a circuit stays legible in grayscale and in light and dark themes.
- Document changes to the netlist format, saved circuit format, and MCP tools so contributors can see what callers and existing circuits rely on.
- Add focused tests that show expected behavior using recognizable circuits and input sequences. Keep the README’s local setup and test commands current.
