# Milestone 3 — Build a 4-bit adder with linked subcircuits

Build and save a 1-bit full adder in the browser, place it four times in a 4-bit adder, and test the saved result through MCP. A logic change saved to the full adder should reach all four placements. The same 4-bit adder can then be placed inside another circuit, which establishes the reuse needed for an ALU.

## Authoring

- Add eligible saved circuits from the paired circuit workspace to the component picker. A subcircuit uses the usual placement, naming, layout, and wiring gestures. Show the saved circuit's name, expose its single-bit `INPUT` and `OUTPUT` component IDs as labeled pins, and show each output's signal on the wires it drives.
- A subcircuit can contain other subcircuits. Its referenced circuit and all circuits nested within it must be combinational. The circuit being edited or tested can have its own `CLOCK` and `DFF` components. Hide choices that would make the current circuit contain itself directly or indirectly, and reject that reference through any save or simulation entry point.
- Open the full adder from the workspace to edit it for every placement. **Edit only this one** and the confirmation flow for removing affected wires belong to a later release of [ADR 0006](../../adr/0006-link-subcircuits-to-their-saved-circuit.md).
- An unwired subcircuit input reads `X`. The declared initial signal on that `INPUT` applies when the saved circuit runs on its own. An unwired output inside a subcircuit also reads `X` at the placement.

## Saved circuits and workspace validation

A saved circuit with placements uses format version 2. A `SUBCIRCUIT` component has its own component ID and a `circuitId` that identifies the referenced saved circuit. A wire endpoint names the placement's component ID and the child `INPUT` or `OUTPUT` component ID. The saved circuit carries its own layout and revision. The compiler and editor derive the pins from the referenced definitions. Continue to read version 1 files and use the existing flat netlist contract for bare `simulate` and `show_circuit` calls.

The companion indexes saved circuits by ID and resolves a set of definitions for each operation. Each referenced circuit contributes one saved revision to that set, even when several placements use it. A saved parent keeps its own revision when a referenced circuit changes. Keep copying the file under another name subject to the existing duplicate-ID rules, and preserve the ID when a file is renamed in the workspace.

Check a proposed save against the current workspace inside the existing save queue, alongside the revision check and publication. Validate the candidate and the saved dependent circuits that could break because of the change, including indirect dependents. Block a change that would disconnect a wired pin, introduce a combinational loop, make a referenced circuit ineligible, or exceed the compiled size limit of a dependent. For a dependent already broken by an external file change, check the references and wired pins that can be inspected with the available definitions. Allow a valid candidate if the dependent's detectable failures all predate the change. Identify the affected saved circuit and the affected wire or cause when rejecting a save. Keep the saved revisions and the browser draft available on rejection. A parent save validates its own wires against the definitions current at save time.

## Open, refresh, and simulation state

- Opening a saved circuit, refreshing an open draft, and starting an MCP test resolve the latest saved revisions by ID. Refresh updates the definitions used by the current parent draft. Opening the parent from the workspace loads the saved parent itself under the existing draft and save-conflict rules.
- Refresh preserves the parent draft, layout, undo history, and base revision. Use structural changes to the resolved simulation graph to decide when to apply the [Milestone 2 netlist edit rules](2026-12-07-browser-sequential-circuits-design.md#simulation-controls). Carry over the parent's live input values and restart its clocks and flip-flops when components, pins, or wiring used by the simulation change. Layout and revision metadata, and the declared initial signal of a subcircuit input, can be refreshed while the current run continues.
- If a referenced circuit is missing, invalid, or incompatible with the open draft, keep the parent visible and pause simulation. Preserve the placements and wires, using the saved wire endpoints to show affected connections when a definition is unavailable. Identify the affected reference and cause. Allow layout moves and removal of affected wires or placements while other errors remain, so users can repair the draft one edit at a time. Resume simulation when the draft and resolved definitions compile again. Applying an edit or using Refresh can trigger recovery. MCP reports the dependency error for a saved circuit that fails to compile.

## Approaches considered

- **Lower hierarchy to a flat netlist in shared TypeScript.** This would reuse the existing flat Rust entry point. The TypeScript code would need to validate named pins and drivers, allocate valid synthetic IDs, and map errors and signals back to the authored circuits.
- **Run a simulator for each subcircuit placement.** This would give each placement its own evaluation loop. It would also require coordination across placements to settle signals and detect combinational feedback through their pins.
- **Resolve in the companion and compile in Rust.** Use this approach. Feed the root and its resolved definitions into one Rust compile. Validate authored connections, lower each placement to signals in one graph, and use the existing topological sort and evaluation loop. Map signals and errors back to visible pins. The browser worker can validate draft edits against the resolved definitions without a workspace request for every wire candidate. The same compiler validates saves and runs MCP tests. [Compiler decision](../../adr/0007-compile-linked-circuits-into-one-simulation-graph.md)

## Limits and performance

Keep the authored limit at 128 components and 256 wires per sheet. Give expansion a separate budget. Count the components and wires visited across all placements, including subcircuit components, so deeply nested chains and repeated placements both count against it. Check the budget during expansion and report a circuit-size error before an oversized hierarchy is allocated. The initial proposed limits are 1,024 components and 2,048 wires across the hierarchy, subject to the browser measurement. Keep the existing per-file size limit.

Measure elapsed time from starting a wire in the browser to showing valid targets on the 4-bit adder. Record the browser, hardware, and circuit size alongside the result. The milestone uses that walkthrough as its editor performance check. Raising flat netlist limits, optimizing large-sheet wiring, and replacing SVG belong to the CPU-scale work.

## MCP tools

- `inspect_circuit` returns the authored, versioned saved circuit with its layout and placements.
- `test_circuit` resolves the current saved circuit and its dependencies once at the start of the test. The result retains the root `id` and `revision` and adds a map of referenced circuit IDs to the saved revisions used. It checks the root's named outputs using the existing per-step expectations.
- `replace_wire_driver` accepts named subcircuit pins in the saved circuit tools. It still uses the inspected parent revision for conflict checks and returns the saved circuit and its new revision. The companion validates the new driver, the destination, and any affected dependent circuits through the same save path as the browser.

## Acceptance walkthrough

1. In desktop Firefox, build a full adder using the [existing Rust fixture](../../../engine/src/tests.rs#L111). Name the three inputs `a`, `b`, and `carry_in`, and the two outputs `sum` and `carry_out`. Save it to the paired workspace.
2. On a new sheet, place that saved circuit four times. Wire separate parent inputs to each placement's `a` and `b` pins, connect each `carry_out` to the next `carry_in`, and drive the first `carry_in` with a parent input initially set to `0`. Expose the four sum bits and final carry as parent outputs. Save and reopen the same circuit ID and inspect it through MCP. The parent contains four placements referencing one saved circuit ID.
3. Use `test_circuit` to verify that `7 + 1` produces `1000` with carry `0` and `15 + 1` produces `0000` with carry `1`. Also verify `15 + 0` with the first carry input set to `1`, which produces `0000` with carry `1`. The trace identifies the parent revision and the full adder revision. Place the 4-bit adder inside another saved circuit and run a test that identifies both referenced revisions.
4. Open the full adder from the workspace or use MCP to change the driver of its `sum` output to the intermediate `a XOR b` gate. Save it. Refresh the open 4-bit adder and repeat the MCP test. With `a = 15`, `b = 0`, and first carry input `1`, all four sum bits now read `1` and the final carry stays `1`. The trace identifies the new full adder revision. Verify that the parent revision stays the same and that Refresh keeps an unsaved parent layout move. Restore the original driver.
5. In a saved test circuit with a spare parent input, use `replace_wire_driver` to change the source of a wire driving a placement's `carry_in`. Verify the named pin by inspection, then set the two possible sources to different values and confirm which one controls the result.

Cover rejection of recursive references, a combinational loop through a pass-through subcircuit, and child saves that would break direct and indirect dependents. Verify unwired inputs read `X`, a missing definition leaves the parent visible, and Refresh recovers after the definition is restored. Remove two stale draft wires one at a time and verify that the draft survives both edits and simulation resumes after the second. In a parent with a clock and flip-flop, verify a logic-changing Refresh restarts the simulation and preserves live inputs, while a child layout edit preserves the current run. Exercise the size guard with repeated nested placements. Run the existing flat half-adder and 2-bit counter workflows as regression coverage.
