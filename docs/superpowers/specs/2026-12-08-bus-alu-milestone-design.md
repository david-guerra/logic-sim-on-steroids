# Milestone 4 — Build a 4-bit ALU with buses

Build a working multi-bit input first. In the browser, place a 4-bit `INPUT` and `OUTPUT`, connect them with one wire, and set the input to `0111` in one action. Save and reopen the circuit, then drive the same input and check the same output through MCP. Use those capabilities to build a 4-bit ALU that can be placed in another saved circuit.

## Bus authoring and simulation

- Support widths from 2 through 8 bits on multi-bit `INPUT`, `OUTPUT`, split, and join components. Default new multi-bit components to 4 bits. Existing single-bit inputs keep their click-to-toggle control.
- Display the full value at each multi-bit input and output. A bus value has exactly one character per bit, with the most significant bit on the left. Each character is `0`, `1`, or `X`. A live input edit commits the whole value in one simulation update. An invalid edit leaves the previous value in use. The declared initial value is a separate setting that applies on open and reset. New browser inputs start with an all-zero initial value.
- A split takes one bus and exposes one single-bit output per bit. A join takes one single-bit input per bit and exposes one bus output. Label the bit pins `0` through `width − 1`, with `0` the least significant bit. Use stable endpoint names for the pins that the browser and MCP can address.
- A bus wire connects equal-width pins. Reject width mismatches in browser wiring, workspace saves, and MCP driver replacement. Show the width on bus pins and distinguish bus wires from one-bit wires by line weight. Identify both widths when reporting a mismatch. A join input without a driver contributes `X` to its bit. An undriven bus reads `X` in every bit.
- Choose the width when placing a component. An in-place width edit requires disconnecting its wires first so it cannot silently drop or reinterpret a connection.

## Saved circuits and MCP

- A multi-bit `INPUT` or `OUTPUT` becomes one named pin of the same width when the saved circuit is placed as a subcircuit. The parent drives the input and the child supplies the output. An unwired placement input reads all `X` regardless of the initial value used when the child runs on its own.
- Keep linking by saved circuit ID and resolving current revisions on open, Refresh, and MCP testing. A child save that would invalidate a wired pin in a saved dependent is rejected through the existing dependent checks. If an open draft alone has an incompatible wire after Refresh, keep it visible for repair and pause simulation until it compiles again. Use the existing simulation restart rules for structural changes and carry over live inputs whose names and widths still match.
- Version saved circuits that use the new component or value format. Keep version 1 and version 2 circuits readable with their existing meaning. The bus entry points for this milestone are the standalone browser editor and the saved-circuit MCP tools. The bare `simulate` and `show_circuit` tools continue to accept single-bit netlists. `inspect_circuit` exposes the authored widths, and `replace_wire_driver` continues to address endpoints by component and pin ID.
- `test_circuit` accepts and returns whole bus values such as `"0111"` and `"10X0"` in its existing per-step maps. Single-bit values keep their existing `0`, `1`, and `"X"` representation. Validate a value against the named pin's width before running the test. The trace records the root and dependency revisions it used.

## The ALU

Expose `A` and `B` as 4-bit inputs, `Select` as a single-bit input, and `Result` as a 4-bit output. Split `A` and `B` to drive the saved 4-bit adder and four AND gates. Set `Select` to `0` for ADD and `1` for bitwise AND. Use existing single-bit gates to select each result bit, then join the selected bits into `Result`. ADD wraps modulo 16. Use a fixed one-bit zero source inside the ALU for the saved adder's carry-in so it can also run inside a parent circuit. The ALU can be built with the editor's normal authoring tools.

## Approaches considered

- **Width-aware wiring with explicit split and join.** This is the chosen approach. The saved adder and current gates can participate in a bus circuit through visible bit connections. Compile authored buses to groups of one-bit signal slots in the shared Rust hierarchy compiler. The existing evaluation order and three-state gate behavior can serve the wider circuit. Reassemble values at the named pins that the browser and MCP read, and bound expansion before allocating the bit-level graph. [Hierarchy compiler decision](../../adr/0007-compile-linked-circuits-into-one-simulation-graph.md)
- **Multi-bit gates and a bus multiplexer in the first release.** These would shorten the ALU wiring. They would also require more component types or width rules while the saved adder would still need split and join to use its individual bit pins. This milestone uses the existing gate set. Native multi-bit operations and CPU-scale limits can follow when a later circuit needs them.

## Acceptance walkthrough

1. In Firefox, connect a new 4-bit input directly to a 4-bit output. Enter `0111` and then `10X0`, and see each value at the output as a whole. Try a value of the wrong length and a 4-bit to 1-bit wire. Check that the input and circuit keep their previous valid state. Set a declared initial value, change the live value, then verify reset and save/reopen use the initial value. Run an MCP test for the same values and check that it flags a mismatched expectation.
2. Wire a split to a join, first with matching bit positions and then with bits `0` and `3` swapped. With `0001` at the input, confirm the first output is `0001` and the swapped output is `1000`. Check that removing one join input wire makes only that bit `X`. Exercise both 2-bit and 8-bit connections, and reject widths above the range.
3. Build and save the ALU in Firefox using the Milestone 3 adder. Verify that `0111` and `0001` give `1000` in ADD mode and `0001` in AND mode. Verify that `1111 + 0001` wraps to `0000`. Test those same vectors through MCP, using the single-bit `Select` value and whole bus values for the operands and result.
4. Place the ALU in a parent circuit. Drive `A` and `B` with one wire each, drive `Select` with a single-bit input, and observe `Result` over one wire. Save, reopen, and test the parent. Verify that the MCP trace identifies the ALU, adder, and full-adder revisions. Try a driver replacement with an incompatible width and a child width change that would break a saved dependent, and verify that both saves are rejected. Verify that a draft-only mismatch after Refresh can be repaired in place.
5. Run the existing flat half-adder, 2-bit counter, and linked adder workflows. Exercise the size guard with repeated nested bus placements.
