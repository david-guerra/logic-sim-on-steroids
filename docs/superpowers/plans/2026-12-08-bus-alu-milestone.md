# 4-bit ALU with Buses Implementation Plan

> **For agentic workers** — Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to work through the tasks in order. Check off steps as they pass.

**Goal** — Build, save, and test a 4-bit ALU whose operands and result each travel on one wire, including when it is nested in a parent circuit.

**Architecture** — The Rust hierarchy compiler validates authored pin widths, maps each pin to ordered single-bit signal slots, and uses the existing evaluator. The browser and saved-circuit tools exchange whole values through WASM. The companion continues to resolve saved revisions and validate saves and dependent circuits.

**Tech stack** — Rust, `wasm-bindgen`, TypeScript, React, SVG, MCP, Vitest, and Firefox through Selenium.

**Spec** — [Milestone 4 design](../specs/2026-12-08-bus-alu-milestone-design.md).

## Global constraints

- Buses have widths from 2 through 8 bits. New multi-bit components default to 4 bits. Existing one-bit inputs use their click-to-toggle control.
- Values have one character per bit, most significant bit first, using `0`, `1`, and `X`. The split and join pins are labeled from `0` for the least significant bit. A wire connects pins of equal width.
- Keep reading v1 and v2 saves. The browser editor and saved-circuit MCP tools expose buses. Bare `simulate` and `show_circuit` accept single-bit netlists.
- Preserve the authored sheet limits, saved identity, dependency revision traces, save conflict checks, and authored wire endpoints. Bound the work of bit expansion before allocating graph storage.
- Verify through the normal editor, local companion, and stdio MCP. Use the same Rust compiler for all authored simulation and validation paths.

## Review focus

- A batch has one valid input and one wrong-width input. Reject it before changing either input or advancing clocks. Task 1.
- A failed width edit has an existing wire or a live input value of the old width. Keep the connected draft intact, and use the new initial value once a disconnected input changes width. Task 3.
- A bus fans out to multiple destinations and two sources try to drive one destination. Accept the first case and reject the second as a duplicate driver. Tasks 1 and 4.
- A bus crosses a linked boundary and returns through split and join. Detect actual per-bit combinational cycles, including when two other bits in the same buses are acyclic. Task 4.
- A draft recovers after a child pin width changes. Keep the stale wire visible and removable, then resume on a compatible connection without dropping layout or compatible live inputs. Task 5.

## File responsibilities

| Area | Files | Responsibility |
| --- | --- | --- |
| Engine | `engine/src/hierarchy.rs`, `engine/src/netlist.rs`, `engine/src/simulation.rs`, `engine/src/wasm.rs`, `engine/types.ts` | Authored pin groups, width checks, ordered signal slots, and scalar or bus values at the boundary |
| Companion and tools | `server/src/circuit-workspace.ts`, `server/src/companion-protocol.ts`, `server/src/schema.ts`, `server/src/tools.ts` | Version selection, current dependency revisions, save validation, and MCP arguments and traces |
| Editor | `ui/src/simulator.ts`, `ui/src/editor/engine/`, `ui/src/editor/model/`, `ui/src/editor/renderer/`, `ui/src/editor/components/` | Worker values, input controls, pin metadata, wire verification, and rendering |
| Integration | `ui/test/firefox.test.mjs`, `server/test/`, `README.md` | User walkthroughs, tool compatibility, and the saved-circuit format |

## Task 1 — Compile and simulate a direct bus

**Files** — Modify `engine/src/{hierarchy,netlist,simulation,wasm,lib}.rs`, `engine/types.ts`, and `engine/src/hierarchy_tests.rs`. Keep the flat `Circuit` type and `engine/circuit.schema.json` on the single-bit contract.

**Interfaces** — Add `CircuitValue = Signal | string` and `CircuitValues = Record<string, CircuitValue>` in `engine/types.ts`. Extend `AuthoringComponent` with `INPUT` and `OUTPUT` forms that carry `width: number`. For a multi-bit `INPUT`, `initial?: string` is an exact-width value. Omitted initial values read as all `X` in the engine. Add an `AuthoredSnapshot` TypeScript type with `CircuitValues` in `outputs`, `signals`, and `pin_signals`. Keep `Snapshot` for scalar callers such as `ui/src/app.ts`. Add Rust `Simulator::update_values(&mut self, updates: &BTreeMap<String, CircuitValue>, advance_clock: bool) -> Result<Snapshot, String>`. The WASM `update(input_json, advance_clock)` calls this method. Retain the scalar Rust `update` entry point as an adapter and keep the JSON representation of one-bit values.

- [ ] Add failing hierarchy tests `direct_bus_preserves_bit_order_and_unknowns` and `invalid_bus_update_is_atomic`. Drive `A.out → Result.in` at width 4. Assert initial `0000`, update to `0111` and `10X0`, and assert exact output strings. In a separate batch set a scalar input and send `A: "101"` with clock advancement enabled. Assert the error identifies `A` and width 4, and the next snapshot has the old scalar input, bus, and clock values. Exercise widths 2 and 8, reject 0, 1, and 9 on explicit bus components, and reject a 4-to-1 wire with both widths in the error. Fan out `A.out` to two outputs, then assert that adding a second driver to either output fails.
- [ ] Run `cargo test --locked direct_bus` and `cargo test --locked invalid_bus_update_is_atomic`. Expect the resolved fixture to fail on its `width` field or bus value.
- [ ] Extend the resolved format and compile authored endpoints into ordered groups of scalar signal slots. Validate component widths, endpoint directions, driver count, and matching widths before wiring the bit slots. Reuse scalar gate evaluation and the existing order and cycle checks. Use slot groups to apply complete input batches and reassemble authored snapshots. Count authored traversal and lowered work so repeated placements and wide signals stay bounded. Include width and exposed pin associations in graph equivalence and exclude input initial values as today.
- [ ] Run `cargo test --locked` and `npm run build`. Expect scalar and bus engine tests and the WASM build to pass. Commit `feat: compile and simulate multi-bit inputs and outputs`.

## Task 2 — Save and test a direct bus through MCP

**Files** — Modify `server/src/{circuit-workspace,companion-protocol,schema,tools}.ts`, `server/test/companion.test.mjs`, and `server/test/mcp.test.mjs`.

**Interfaces** — Add `{ version: 3; netlist: AuthoringCircuit }` to `SavedCircuit`. Use `CircuitValues[]` for saved `test_circuit` inputs and expectations. Retain the tool arguments `id`, `input_sequence`, and `expected_outputs`, and the current trace shape. The string arm of the saved-tool value schema accepts `^[01X]{2,8}$`. The resolved netlist and the root's named input and output metadata determine exact width.

- [ ] Add failing tests `saves and reopens a direct bus circuit` and `tests saved bus values by width`. Assert that a 4-bit pass-through saves as v3 and reopens with the same ID, revision, layout, and width. Assert `0111` and `10X0` round-trip in `test_circuit`, an omitted input retains its last value, and an incorrect but valid expected value yields the correct failed step. Assert a wrong-length input or expectation identifies the named pin and expected width. Verify that a wrong-width save fails without publishing a revision, and that bare `simulate` and `show_circuit` reject the authored bus fields.
- [ ] Run `npm run build && node --test --test-concurrency=1 server/test/companion.test.mjs server/test/mcp.test.mjs`. Expect v3 save and saved-tool value assertions to fail.
- [ ] Choose v3 for new authored features in the root netlist, v2 for a legacy root with placements, and v1 for a legacy flat root. Run v3 through the resolved compiler, including roots without dependencies. Interpret each file under its declared format and keep the original authored netlist when parsing for indexing. Validate saved-test value names and widths for every step before simulation, using the same opened revision for validation and execution. Decode saved-tool trace steps as `AuthoredSnapshot`. Keep the existing `{}` step behavior and dependency revisions.
- [ ] Rerun the build and both server test files. Expect v1, v2, and v3 workflows and the bare-tool compatibility checks to pass. Commit `feat: save and test bus circuits through MCP`.

## Task 3 — Place, wire, and edit a bus in the browser

**Files** — Modify `ui/src/simulator.ts`, `ui/src/editor/engine/{circuit-engine,engine-core,engine-protocol}.ts`, `ui/src/editor/model/{circuit-edits,editor-model,editor-model.test,layout,subcircuit-pins}.ts`, `ui/src/editor/canvas/canvas-controller.ts`, `ui/src/editor/components/{component-picker,editor-app,selection-actions,workspace-dialog}.tsx`, `ui/src/editor/renderer/{circuit-renderer,svg-renderer}.ts`, `ui/src/editor/renderer/svg-renderer.css`, and `ui/test/firefox.test.mjs`.

**Interfaces** — Add `PinDescriptor.width: number` to the editor model. Read `AuthoredSnapshot` in the engine core. Add optional `Levels.buses: { components: Readonly<Record<string, string>>; pins: Readonly<Record<string, string>> }` next to the transferable scalar buffer and existing pin levels. Widen `CircuitEngine.load`, `refresh`, and `setInputs` to accept `CircuitValues`. Add `EditorModel.setInputValue(id: string, value: string): Promise<void>` and `setWidth(id: string, width: number): Promise<void>`, and widen `setInitial(id: string, initial: CircuitValue): Promise<void>`. Keep `toggleInput` for scalar controls. Use the resolved entry point for authored bus drafts and retain the flat simulator path for the in-chat viewer.

- [ ] Add failing model tests `edits a whole bus value without changing its initial value` and `changes width only on disconnected components`. Assert one worker update for `A: "10X0"`, no change on `101` at width 4, reset to the saved initial value, and that a wired width edit leaves wires and history intact. After disconnecting, change an 8-bit input to width 2 and check that the old live value is discarded and the new all-zero initial value is valid. Add a Firefox test `Firefox saves and tests a direct bus through MCP` that uses the picker and value controls, checks `0111` and `10X0` at the output, attempts an invalid value and incompatible wire, and checks reset, reopen, and the MCP trace for the same saved ID.
- [ ] Run `npm run test:unit` and `npm run test:firefox`. Expect the new model and browser assertions to fail on the missing controls or values.
- [ ] Add width selection at placement and a width control for disconnected components. Place a new multi-bit input with an all-zero initial value. Display separate live and initial controls, validate before committing, and apply a valid live value as one model command. Editing the declared initial bus value, including undo and redo, preserves the running simulation. On width change reset a multi-bit input's declared initial value to zeros at the new width in the same undoable edit. Preserve compatible live inputs through existing rename and graph reload paths. Show width labels and heavier bus wires. Keep keyboard and pointer wiring on the existing candidate path and surface the compiler's mismatch reason. Render bus values alongside the existing one-bit states. Reuse the normal save, reopen, and draft recovery paths for v3.
- [ ] Run `npm run test:unit && npm run test:firefox`. Expect the first user-facing checkpoint to pass in Firefox with MCP. Commit `feat: edit and display bus values in the browser`.

## Task 4 — Split, join, and carry a bus across a linked boundary

**Files** — Modify `engine/src/{hierarchy,hierarchy_tests,netlist}.rs`, `engine/types.ts`, `server/src/{circuit-workspace,schema}.ts`, `server/test/{companion,mcp}.test.mjs`, `ui/src/editor/model/{editor-model,editor-model.test,layout,subcircuit-pins}.ts`, `ui/src/editor/components/component-picker.tsx`, `ui/src/editor/renderer/svg-renderer.ts`, and `ui/test/firefox.test.mjs`.

**Interfaces** — Add authored `SPLIT` and `JOIN` components with `width: number` and a `LOW` component with one fixed-zero `out` pin. `SPLIT.in` and `JOIN.out` are bus pins. `SPLIT.bit0` through `bit7` and `JOIN.bit0` through `bit7` are stable scalar pin IDs, present only where the width includes that bit. Label them with the bit number. A linked boundary uses the child `INPUT` or `OUTPUT` ID as one pin with its full width. For multi-output components and placements, return visible output signals via `pin_signals["component.pin"]`.

- [ ] Add failing tests `split_join_maps_low_bit_to_bit0` and `detects_cycle_on_a_single_lane_across_a_placement`. Assert that `0001` round-trips, swapping lanes 0 and 3 yields `1000`, removing the wire for bit 0 yields `100X`, and an undriven child input yields `XXXX` even if its own declared initial value is `0000`. Verify grouped fan-out, a `LOW.out` reading `0` inside a placement, and a loop on one lane reported as a combinational cycle. Add a browser walkthrough for split and join with 2-bit and 8-bit components. Add an MCP test for replacing a scalar driver at `JOIN.bit0` and a companion test for rejecting a width change through a transitive dependent.
- [ ] Run `cargo test --locked`, `npm test`, and `npm run test:firefox`. Expect the new component, linked width, and wire assertions to fail.
- [ ] Compile split and join as lane connections in the existing scalar graph, using passthrough slots where needed. Compile `LOW` as a fixed source in the authored format and keep it outside the public interface of a placement. Derive named boundary pin groups from child I/O. Use the same width, directed pin, and cycle validation at wire candidates, save, and MCP replacement. Keep formatting strings most-significant-bit first while bit endpoint `bit0` addresses the least significant bit. Expose both bus widths and numbered bit pins in the existing renderer and picker.
- [ ] Rerun the Rust, Node, and Firefox suites and confirm v3 can reference the existing v2 adder. Commit `feat: split, join, and link buses across saved circuits`.

## Task 5 — Verify the saved and nested ALU

**Files** — Modify `ui/test/firefox.test.mjs` and `README.md`, with fixes confined to the layers that own any failing behavior. Reuse the full-adder and four-placement 4-bit adder setup from the existing Firefox walkthrough.

- [ ] Add `Firefox builds a bus ALU and tests its placement through MCP`. Build the ALU using normal placement and wire actions. Use `LOW` for `carry_in`. For each bit wire `(sum AND NOT Select) OR (and_result AND Select)` to join. With `A = "0111"`, `B = "0001"`, assert `Select = 0` yields `"1000"` and `Select = 1` yields `"0001"`. Assert `A = "1111"`, `B = "0001"`, `Select = 0` yields `"0000"`. Save, reopen, and run those same vectors through MCP.
- [ ] Nest the saved ALU in a parent and assert one bus wire each for `A`, `B`, and `Result`, plus one scalar wire for `Select`. Save, reopen, and test the parent. Assert the trace includes exactly the ALU, adder, and full-adder dependency revisions. Reject a wrong-width driver replacement and keep the saved revision. In a separate draft, connect to a child pin that can change width without breaking any saved dependent. Change the child width, Refresh, verify the stale wire stays visible for removal, and repair the connection. Assert layout and the same-width root input survive and simulation resumes.
- [ ] Run `npm run test:firefox` and resolve acceptance failures at their owning layer. Include a repeated wide-placement Rust fixture that reaches the bit-level size guard and a scalar hierarchy fixture that reaches the existing hierarchy size guard.
- [ ] Document v3 saved fields, value syntax, live and initial controls, and saved-tool examples in `README.md`. Run `cargo test --locked`, `npm test`, `npm run test:firefox`, and `git diff --check`. Confirm the half-adder, counter, linked adder, direct bus, and nested ALU regressions pass. Commit `test: verify a saved bus ALU in Firefox and MCP`.
