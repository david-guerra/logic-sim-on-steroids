# Linked Subcircuit Adder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal** — Build, save, reopen, and test a 4-bit adder made from four linked placements of one saved full adder.

**Architecture** — The companion indexes saved files and resolves one revision of each referenced circuit per operation. Rust validates and compiles that hierarchy into one graph. The browser worker uses the same compiler for live edits, and MCP uses it for saved tests.

**Tech stack** — Rust, WebAssembly, TypeScript, React, SVG, Node.js, MCP, Firefox and Selenium.

**Spec** — [Milestone 3 design](../specs/2026-12-07-linked-subcircuit-adder-design.md) · [Tracking issue #11](https://github.com/david-guerra/logic-sim-on-steroids/issues/11)

## Global constraints

- Combinational subcircuits can nest. The top-level circuit can have `CLOCK` and `DFF` components. Single-bit pins carry `0`, `1`, or `X`.
- Keep 128 components and 256 wires per sheet, plus the 256 KiB saved-file and request limits. Start with a budget of 1,024 components and 2,048 wires across visited placements, subject to the Firefox measurement.
- Keep version 1 flat files readable and preserve the bare `simulate` and `show_circuit` schemas. Write version 2 for saved files with linked placements.
- Preserve the local companion, browser worker, save-conflict behavior, and renderer boundary defined by the existing ADRs.
- Keep the spec's first-release authoring scope. Shared edits start by opening the referenced circuit from the workspace. A save that breaks a wired pin in a saved dependent is rejected with a diagnosis.

## Review focus

- A placement output named `in` and input named `out` keep their actual direction. Task 4.
- A proposed edit could break a wired pin in a dependent already missing a different definition. Reject the new pin break and allow repairs to the pre-existing missing definition. Task 2.
- A linked circuit reads one saved revision across repeated placements and within every step of a single MCP test. Task 3.
- Rewiring a child used in a parent feedback loop can introduce a cycle even through a direct pass-through. Tasks 1 and 2.
- A failed Refresh or a Refresh result for an earlier draft cannot overwrite newer edits. Keep the current draft and allow incremental repair. Task 5.

## Task 1 — Compile a resolved hierarchy in Rust

**Files** — Create `engine/src/hierarchy.rs` and `engine/src/hierarchy_tests.rs`. Modify `engine/src/lib.rs`, `engine/src/netlist.rs`, `engine/src/simulation.rs`, `engine/src/wasm.rs`, and `engine/types.ts`.

**Interfaces** — Add `CircuitPinRef { component: string; pin: string }`, `AuthoringWire { from: CircuitPinRef; to: CircuitPinRef }`, `SubcircuitPlacement { id: string; type: "SUBCIRCUIT"; circuitId: string }`, `AuthoringComponent = Component | SubcircuitPlacement`, `AuthoringCircuit { components: AuthoringComponent[]; wires: AuthoringWire[] }`, and `ResolvedCircuit { root: AuthoringCircuit; rootId?: string; definitions: Record<string, AuthoringCircuit> }`. Expose `Simulator::from_resolved(hierarchy: ResolvedNetlist) -> Result<Self, String>` in Rust and `CircuitSimulator.from_resolved(json: string): CircuitSimulator` in WASM. Add optional `pin_signals: Signals` to `Snapshot` with keys `component.pin` for top-level subcircuit output pins. `graph_key(): string` returns a deterministic structural signature for the resolved simulation graph.

- [ ] Add failing Rust tests `nested_adder_projects_distinct_output_pins`, `unwired_ports_read_unknown`, `rejects_recursive_and_stateful_references`, `rejects_feedback_through_pass_through`, `bounds_expansion`, and `graph_key_tracks_simulation_structure`. Assert the 4-bit output and carry pairs `(8, 0)`, `(0, 1)`, and `(15, 1)` after swapping the shared sum driver. Check that declared child input `0` still reads `X` at an unwired placement. Cover duplicate drivers, flat versus nested feedback, and both expansion limits. Assert equal graph keys for changes to a child's declared input initial signal and distinct keys for a changed child wire.
- [ ] Run `cargo test --locked hierarchy_tests`. Expect failures because the resolved entry point is absent.
- [ ] Implement the resolved entry point. Validate each authored sheet and named endpoint before lowering. Use compiler-internal passthrough nodes for boundary signals so an undriven pin reads `X` and feedback remains in the graph for the existing topological sort. Keep paths relative to each placement, apply the expansion budget as definitions are visited, and project only root-visible signals. Keep the flat parser strict and the evaluation loop shared. Expose stable diagnostic locations based on authored component and pin IDs for affected-save validation.
- [ ] Run `cargo test --locked && npm run build:wasm`. Expect existing flat fixtures and the new hierarchy fixtures to pass. Commit `feat: compile resolved circuit hierarchies`.

## Task 2 — Resolve workspace definitions and validate saves

**Files** — Create `server/src/circuit-resolution.ts`. Modify `server/src/circuit-workspace.ts`, `server/src/companion.ts`, `server/src/companion-protocol.ts`, and `server/test/companion.test.mjs`. Narrow the legacy flat-only code paths in `server/src/tools.ts`, `ui/src/editor/components/workspace-dialog.tsx`, and `ui/src/editor/workspace/draft-recovery.ts` until Tasks 3–5 migrate their callers.

**Interfaces** — `SavedCircuit` is a discriminated union of `{ version: 1; netlist: Circuit }` and `{ version: 2; netlist: AuthoringCircuit }` with the existing identity, revision and layout. `CircuitDefinition { name: string; revision: string; netlist: AuthoringCircuit }`. `CircuitResolution { definitions: Record<string, CircuitDefinition>; problems: { circuitId: string; message: string }[] }`. Workspace operations `readResolved(id: string): Promise<SavedCircuitEntry & CircuitResolution>`, `resolve(netlist: AuthoringCircuit, rootId?: string): Promise<CircuitResolution>`, and `listSubcircuits(rootId?: string): Promise<SavedCircuitSummary[]>` use `GET /circuits/:id/resolved`, `POST /resolve`, and `GET /subcircuits` with optional `rootId` query parameter respectively. Keep the existing raw read route for inspection and editing.

- [ ] Add failing companion tests `resolves one revision per circuit`, `blocks a newly invalid dependent`, and `permits repair with a pre-existing missing definition`. Assert version 2 written for the linked parent, same version 1 child ID after a file rename, one definition for four placements, and a visible raw parent with a missing definition. Assert a rejected rename/removal identifies the wired pin even if another child is missing. Cover a saved transitive dependent that develops a combinational loop after an internal change, a stale parent revision, and a repair that preserves an unrelated error in the dependent.
- [ ] Run `npm run build && node --test server/test/companion.test.mjs`. Expect the new route or save assertions to fail.
- [ ] Split indexing from hierarchy validation so structurally readable parents stay available for repair. Resolve reachable definitions once from an indexed view. Return resolution problems with circuit IDs and use the Rust compiler to validate the candidate and affected saved dependents in the existing save queue. Compare the candidate with the current indexed view for already-invalid dependents and check available references and wire endpoints before relying on successful graph compilation. Preserve duplicate-ID errors and the shared save conflict check. Keep list results stable when a referenced file cannot resolve. Use an explicit version 1 check in existing flat-only open and test paths until their linked paths land. Keep the existing flat recovery payload type until the editor draft type widens.
- [ ] Verify `npm run build && node --test server/test/companion.test.mjs`. Commit `feat: resolve and validate linked circuit workspace saves`.

## Task 3 — Test and rewire linked circuits through MCP

**Files** — Modify `server/src/companion-client.ts`, `server/src/schema.ts`, `server/src/tools.ts`, and `server/test/mcp.test.mjs`.

**Interfaces** — Add workspace client `openResolved(id: string): Promise<SavedCircuitEntry & CircuitResolution>`. Use the Rust `ResolvedCircuit` entry point from Task 1. `test_circuit` adds `dependency_revisions: Record<string, string>` for linked circuits. Pass `AuthoringWire` endpoints to the saved `replace_wire_driver` schema and tool, with semantic direction and pin validation performed on save.

- [ ] Add a failing stdio test `tests nested saved circuits and rewires named pins`. Assert that `inspect_circuit` exposes placements and layout, a three-vector test passes with expected sum/carry `(8, 0)`, `(0, 1)`, `(0, 1)`, and a nested trace identifies both dependency IDs and revisions. Change the shared sum driver, assert new root test results and child revision under the same parent revision, then rewire a named `carry_in` and confirm only the new source controls it. Assert readable diagnostics on a missing definition, stale edit, and invalid pin direction. Retain the existing bare-tool assertions.
- [ ] Run `npm run build && node --test server/test/mcp.test.mjs`. Expect the linked trace or saved rewire to fail.
- [ ] Implement the paired-tool changes. Pass a single resolved set to the simulator at test start and reuse it for every step. Report only revisions from that set. Keep the bare tool contract and return the authored record from inspection.
- [ ] Run `npm run build && node --test server/test/mcp.test.mjs`. Commit `feat: test and rewire linked circuits through MCP`.

## Task 4 — Place, wire, and render linked subcircuits in the browser

**Files** — Modify `ui/src/editor/model/{circuit-edits,editor-model,editor-model.test,layout}.ts`, worker and engine files in `ui/src/editor/engine/`, `ui/src/simulator.ts`, `ui/src/editor/renderer/{circuit-renderer,svg-renderer}.ts`, `ui/src/editor/renderer/svg-renderer.css`, `ui/src/editor/components/{component-picker,editor-app,editor-context,workspace-dialog}.tsx`, and `ui/src/editor/workspace/companion-client.ts`. Add `ui/src/editor/model/subcircuit-pins.ts` for pin and placement presentation.

**Interfaces** — `PinDescriptor { id: string; direction: "input" | "output" }`. `pinsFor(part: AuthoringComponent, definitions: CircuitResolution["definitions"], wires: readonly AuthoringWire[]): PinDescriptor[]` provides pin direction, including placeholders for stored connections. Browser client methods mirror Task 2. Widen `Draft.netlist` to `AuthoringCircuit` and add `EditorState.resolution: CircuitResolution`. Add model `placeSubcircuit(circuitId: string, resolution: CircuitResolution): Promise<void>` using the open picker position. Editor `Levels` becomes `{ components: Uint8Array; pins: Readonly<Record<string, number>> }`. Extend `CircuitEngine.load` and `checkWires` with an optional `ResolvedCircuit["definitions"]` argument and optional saved root ID.

- [ ] Add failing model tests `wires named pins using their actual directions` and `projects each subcircuit output to its own route`. In the first, connect a subcircuit output named `in` to a subcircuit input named `out`. In the second, assert the two output wires carry `0` and `1` independently and `checkWires` rejects a second driver. Check the browser reaches the Rust compiler with the current definitions and that repeat placement and undo work. Add a Firefox selector assertion for keyboard-reachable named pins on both sides of the symbol.
- [ ] Run `npm run test:unit`. Expect model failures for the absent placement and pin support.
- [ ] Use resolved pin metadata for orientation, target selection, route layout, and signal painting. Keep the existing SVG behavior for primitives. Share the workspace connection and saved circuit ID with the picker. Fetch definitions when placing a circuit, retaining already-loaded definitions by ID until Refresh, and use the worker to revalidate the resulting draft and subsequent wire checks. Transfer the `components` buffer through the existing worker protocol and carry named output levels separately.
- [ ] Run `npm run test:unit && npm run build:editor`. Verify the named-pin Firefox assertion in Task 6. Commit `feat: place and wire linked subcircuits in the browser`.

## Task 5 — Refresh a draft and recover from dependency failures

**Files** — Modify `ui/src/editor/model/editor-model.ts`, `ui/src/editor/model/editor-model.test.ts`, `ui/src/editor/engine/engine-core.ts`, `ui/src/editor/engine/circuit-engine.ts`, `ui/src/editor/workspace/draft-recovery.ts`, and `ui/src/editor/components/{workspace-dialog,top-bar,status-bar}.tsx`.

**Interfaces** — Add `EditorState.simulationProblem?: string`. `EditorModel.refreshSubcircuits(resolve: (netlist: AuthoringCircuit, rootId?: string) => Promise<CircuitResolution>, rootId?: string): Promise<void>` applies a result to the draft it belongs to. Extend model open to adopt an authored draft with optional `CircuitResolution`, including unresolved drafts. Add worker `refresh(netlist: AuthoringCircuit, inputs: Signals, definitions: ResolvedCircuit["definitions"], rootId?: string): Promise<Levels>` to compare graph keys before replacing the running simulator.

- [ ] Add failing model tests `refresh keeps draft and only restarts on a changed graph`, `removes broken wires one at a time`, and `ignores a refresh result for an earlier draft`. Assert layout, history, base revision, and live inputs survive Refresh. Check held count and clock survive a layout-only revision, and clocks and DFFs restart for a changed child wire. Start a refresh, edit or reopen a draft before it resolves, and verify the earlier response cannot overwrite the latest draft. Check that removing the first of two stale wires succeeds while paused and that the second removal resumes simulation.
- [ ] Run `npm run test:unit`. Expect failures for Refresh and paused draft adoption.
- [ ] Implement open and Refresh with resolved definitions. Use identity and authored netlist checks so a late result cannot overwrite another draft or apply definitions for an older dependency set. Revalidate active wire previews against the updated definitions. Preserve the running simulation for the same graph key. Put invalid resolved drafts into a visible paused state with affected pins and wires, keep layout moves and removal repairs in history, and compile after each repair. Preserve drafts and the existing revision conflict when a save is rejected. Restore linked drafts by resolving against the paired workspace.
- [ ] Run `npm run test:unit && npm run build`. Commit `feat: refresh and repair open linked circuit drafts`.

## Task 6 — Verify the browser and MCP acceptance walkthrough

**Files** — Modify `ui/test/firefox.test.mjs` and `README.md`. Add a focused test fixture in `ui/test/` only if the existing Firefox test helpers cannot share the full-adder wiring clearly.

- [ ] Add a Firefox walkthrough named `Firefox builds a linked adder that MCP can test`. Build the full adder in the browser, place it four times using the picker, wire the carry chain and root outputs, then save and reopen. Assert bit values, parent and child revisions, and the change to all four sum bits after Refresh. Include a keyboard wiring path and an unsaved parent layout move. Use the same companion and MCP session for testing and the child edit.
- [ ] Run `npm run test:firefox`. If an acceptance assertion fails, reproduce the specific transition and fix it in its owning layer before rerunning.
- [ ] Measure time from starting a wire to SVG target markers being present on the completed adder. Run repeated browser measurements and record the median and range, Firefox version, hardware, and circuit size on issue #11. Avoid a wall-clock assertion in automated tests.
- [ ] Update `README.md` with the v2 saved placement form, named pin wiring, Refresh, and the MCP revision field. Preserve the setup and flat-tool documentation. Run `cargo test --locked`, `npm test`, `npm run test:firefox`, and `git diff --check`. Confirm the linked adder and the flat half-adder and counter regressions pass. Commit `test: verify linked adder across Firefox and MCP`.
