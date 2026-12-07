# Milestone 2 — Browser sequential circuits

Build a synchronous 2-bit counter in the browser, step it through all four counts, save and reopen it with its layout, and verify the same saved circuit through MCP. The counter makes both clock transitions observable and demonstrates that a layout edit, a circuit edit, and a simulation reset have distinct effects on a running circuit.

## Authoring

Expose every existing engine component in the browser picker. Add `CLOCK`, `DFF`, `NOT`, `OR`, `NAND`, and `NOR` to the Milestone 1 palette of `INPUT`, `AND`, `XOR`, and `OUTPUT`. Use the usual placement, naming, wiring, and editing gestures. A DFF has inputs `d` and `clk` and output `q`. Engine validation allows feedback through a DFF and rejects combinational cycles.

For `INPUT` and `DFF`, let the user set a declared initial signal of `0`, `1`, or `X`. A new input starts at `0`. A new DFF starts at `X` until configured. Saved components with an omitted initial signal retain the engine default of `X`. A change to a declared initial signal is a circuit edit that can be undone or redone and saved in the netlist.

## Simulation controls

- **Step clock** is a circuit-wide, keyboard-accessible action available when the draft contains a `CLOCK`. Each invocation toggles every `CLOCK` once and settles the circuit through the existing Rust/WASM simulator. Show the resulting clock levels, flip-flop outputs, and wire signals using the editor's existing signal conventions.
- **Reset simulation** is a circuit-wide, keyboard-accessible action. It starts a fresh run from the declared initial signals with all `CLOCK` components at `0`. The circuit, layout, and edit history survive reset.
- Live input toggles, clock steps, and resets change simulation state only. An `INPUT` wired to a DFF's `clk` pin can generate a rising edge without advancing any `CLOCK` component.
- Layout changes, including layout undo and redo, preserve simulation state. A netlist edit, including netlist undo and redo, starts a fresh run with clocks and DFFs at their starting values. Carry over live values for surviving inputs, including renamed inputs, unless their declared initial signal changed. A changed initial signal supplies that input's starting value. The simulator settles the resulting circuit using its existing rules.

## Approaches considered

- **Circuit-wide manual step and reset.** Use this approach. One clock step exposes both rising and falling transitions and maps directly to one step in an MCP test trace. Reset returns users to a reproducible starting point while keeping the circuit available to edit. Logisim-evolution also provides separate circuit-wide half-cycle stepping and reset. [Logisim-evolution simulation menu](https://github.com/logisim-evolution/logisim-evolution/blob/main/src/main/resources/doc/en/html/guide/menu/simulate.html#L555-L690)
- **Full-cycle step or automatic ticking.** Both make long runs easier. A full-cycle action would perform two of this engine's existing clock steps. Automatic ticking brings pacing and display update behavior into the design. Logisim-evolution offers both as additional controls, and CircuitVerse exposes a configurable clock interval. Consider them with detailed simulation settings in a later milestone. [Logisim-evolution simulation menu](https://github.com/logisim-evolution/logisim-evolution/blob/main/src/main/resources/doc/en/html/guide/menu/simulate.html#L650-L690), [CircuitVerse clock time](https://docs.circuitverse.org/chapter6/chapter6-delayvsclock/#clock-time-ms)
- **Click a clock to advance it.** Digital supports direct clock interaction during manual simulation. A circuit-wide control expresses this engine's rule that a clock step advances all `CLOCK` components together. [Digital clock help](https://github.com/hneemann/Digital/blob/master/src/main/resources/lang/lang_en.xml#L2443-L2455)

The control placement and shortcut keys are implementation choices. Keep them discoverable through the editor's existing keyboard help and use its current visual language. Detailed simulation settings can also revisit which state survives a netlist edit. Future milestones cover broader MCP authoring and linked subcircuits and buses.

## Saved circuits and MCP

Use the existing saved circuit format and revision checks. The netlist carries declared initial signals. Simulation state lives in the current run. Reopening a saved circuit restores the netlist and layout and starts a fresh run. Browser editing and simulation work with the companion stopped. Shared saves use the existing paired circuit workspace.

Use `inspect_circuit` to identify the saved revision and `test_circuit` to test it. Each empty input map advances the clock once. The existing trace reports the evaluated circuit ID and saved revision, actual and expected outputs, and the pass status for each step. The v1 bare-netlist tools and inline viewer continue to use their existing contracts.

## Acceptance walkthrough

Use the public GitHub Pages editor in desktop Firefox with the same companion and MCP setup as Milestone 1. Build the counter from the browser palette, using the [existing Rust counter fixture](../../../engine/src/tests.rs#L154) as the reference wiring.

1. Name the DFFs `q0` and `q1` and connect one `CLOCK` to both `clk` pins. Feed `q0.q` through `NOT` into `q0.d`. Feed `q0.q` and `q1.q` through `XOR` into `q1.d`. Connect `q0.q` to `low` and `q1.q` to `high`. Set both DFFs' declared initial signals to `0`. Verify that the clock starts at `0` and the outputs read `00`, with `high` first.
2. Verify the following trace with **Step clock**, using both pointer and keyboard activation. A rising edge advances the counter and a falling edge holds the count.

   | Clock steps | Clock | High | Low |
   | ---: | ---: | ---: | ---: |
   | 0 | 0 | 0 | 0 |
   | 1 | 1 | 0 | 1 |
   | 2 | 0 | 0 | 1 |
   | 3 | 1 | 1 | 0 |
   | 4 | 0 | 1 | 0 |
   | 5 | 1 | 1 | 1 |
   | 6 | 0 | 1 | 1 |
   | 7 | 1 | 0 | 0 |
   | 8 | 0 | 0 | 0 |

3. From count `10`, move a gate and undo the move. The count and clock level hold through both actions. Edit a wire or rename a component and verify that the clock and flip-flops restart. Advance again, then use **Reset simulation** and verify `00` with the clock at `0`. Undo a circuit edit afterward to verify that reset leaves the edit history available.
4. Save the circuit while it displays a nonzero count. Reopen the same circuit ID and verify the original layout and wiring, both declared initial signals, and a fresh run at `00` with the clock at `0`.
5. Inspect the saved circuit through MCP and run `test_circuit` with eight empty input maps and the expected `high` and `low` values from rows 1–8 above. All rows pass and the trace identifies the inspected circuit ID and saved revision. Change one expectation and verify that the trace identifies that failed row.

Also check that initial-signal edits support all three values on both component types and survive undo and redo, reset restores a toggled input to its declared initial signal, and one clock step advances two `CLOCK` components together. Keep the Milestone 1 half-adder walkthrough and bare-netlist tests as regression coverage.
