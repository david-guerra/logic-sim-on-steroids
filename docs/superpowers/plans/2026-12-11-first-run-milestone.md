# Milestone 7 First Run Implementation Plan

> **For agentic workers** — Use `superpowers:subagent-driven-development` or `superpowers:executing-plans` to work through the tasks in order. Check off each step after verification.

**Goal** — From a fresh visit, open an editable half adder and observe `Sum = 0` and `Carry = 1` with both inputs on. Keep the routes to a blank editor, local saves, and MCP easy to find.

**Architecture** — The static home page links to the existing editor with `?example=half-adder`. The editor model loads the preset as an ordinary browser draft through the WASM worker. Keep example identity and the draft baseline in the editor session. Apply signal and failure colors in the report UI.

**Tech stack** — Static HTML and CSS, TypeScript, React, SVG, the existing Rust/WASM worker, Vitest, and Firefox through Selenium.

**Spec** — [Milestone 7 design](../specs/2026-12-11-first-run-milestone-design.md).

## Global constraints

- The example opens from the built static site with the companion stopped. Both inputs start at `0`. It opens as a fresh browser draft that can be saved using the existing **Save circuit** action.
- Keep shared save formats, simulation semantics, MCP contracts, and workspace recovery rules. The setup guides use the current downloads and companion command.
- Keep the home page and schematic monochrome. Use amber on unknown `X` characters in named outputs and red on failures, with readable text and WCAG AA contrast in light and dark modes.
- Support keyboard operation and a 390 CSS pixel wide first run. Keep both inputs and the named outputs in view at that width.

## Review focus

- An explicit launch shares a tab with recoveries. Open the example and retain every recovery under its original workspace. Task 1.
- The last component of an edited draft is deleted. Keep the draft and Undo history available. Task 1.
- A worker rejects the example load. Keep the blank editor and **Circuits** available with the error visible. Task 1.
- A visitor opens the setup guide from an edited example. Keep the draft in its tab through pairing and save. Task 2.
- A bus contains both known and unknown bits. Color the `X` characters while preserving the exact value and digit order. Task 3.

## File responsibilities

| Area | Files | Responsibility |
| --- | --- | --- |
| Example and session | `ui/src/editor/model/half-adder.ts`, `ui/src/editor/main.tsx`, `ui/src/editor/workspace/use-workspace-navigation.ts` | Build and open the preset, choose startup precedence, and record a clean draft baseline |
| Editor surfaces | `ui/src/editor/components/{editor-app,empty-board,outputs-panel,status-bar,workspace-dialog,subcircuit-navigation}.tsx`, `ui/src/editor/editor.css` | Blank actions, example hint, guide link, and report styling |
| Keyboard focus | `ui/src/editor/model/editor-model.ts`, `ui/src/editor/renderer/svg-renderer.ts` | Focus the first input after an in-editor launch |
| Site and guides | `docs/index.html`, `README.md` | Home page, schematic, setup instructions, and project entry points |
| Verification | `ui/src/editor/model/editor-model.test.ts`, `ui/test/firefox.test.mjs` | Preset failure and real browser workflows |

## Task 1 — Run the half adder in the editor

**Files** — Create `ui/src/editor/model/half-adder.ts`. Modify `ui/src/editor/{main.tsx,workspace/use-workspace-navigation.ts,model/editor-model.ts,model/editor-model.test.ts,renderer/svg-renderer.ts,components/editor-app.tsx,components/empty-board.tsx,components/outputs-panel.tsx,components/subcircuit-navigation.tsx}` and `ui/test/firefox.test.mjs`.

**Interfaces** — Add `createHalfAdderDraft(): Draft`. Use `EditorModel.openDraft(draft)` and add `EditorModel.focusInput(id: string): void` with a `{ kind: "input"; id: string }` focus target. Add `workspace.openHalfAdder(): boolean`, returning whether navigation started. The explicit URL is `editor.html?example=half-adder`. The in-editor action is `#try-half-adder`. The startup props are `initialExample?: boolean` and `initialNavigationError?: string`.

- [ ] Add `Firefox runs and edits the half-adder example` to the browser suite. Use the existing `namedOutputs` helper and `.input-switch` controls. Wait for `{ Sum: "0", Carry: "0" }`, then assert `10`, `01`, and `10` after toggling `A`, `B`, and `A` in that order. Disconnect `Sum.in` through the existing wire selection and Delete actions, assert `Sum: "X"`, and Undo to restore `Sum: "1"`. Verify the hint is visible initially and hides after the netlist edit. Reopen the example and assert its original layout and `00`.
- [ ] Add `Firefox loads the half adder from a pristine blank editor` and `Firefox retains conflict recoveries behind an explicit half-adder launch`. From the blank editor, activate `#try-half-adder` by keyboard and assert focus is on `A`’s switch. In a separate blank draft, add a component and delete it. Assert the example action is unavailable and Undo restores the component. For recovery, reuse the fixture pattern in the existing two-conflict test. Seed two recoveries for one workspace, navigate to the example URL, and assert both recoveries are listed and reopenable in **Circuits**. Assert the ordinary editor URL still activates a recovery. Add a model test `a rejected half-adder load keeps the blank draft` with an engine whose next `load` rejects, asserting the draft reference and undo availability stay intact.
- [ ] Add `Firefox shows a blank editor after half-adder example load fails`. On this test’s served editor page, inject a script before the editor bundle that intercepts the first worker `load` request and responds with its request ID and `error: "Could not load the test circuit."`. Open the example URL, assert that the alert contains that reason, and open **Circuits**. Verify that no example components appeared and the blank editor can still load the example with the worker restored. Update the test server to match URL pathname so an editor query is served under the Pages prefix.
- [ ] Run `npm run test:unit` and `npm run build:site && node --test --test-name-pattern='half.adder (example|from|launch)' ui/test/firefox.test.mjs`. Expect failures on the missing preset or entry points.
- [ ] Implement the preset with `A`, `B`, `XOR`, `AND`, `Sum`, and `Carry`. Wire `A.out` and `B.out` to `a` and `b` on each gate. Connect `XOR.out` to `Sum.in` and `AND.out` to `Carry.in`. Place the two input origins at `(48, 96)` and `(48, 192)`, the gates at `(244, 96)` and `(244, 192)`, and the outputs at `(440, 96)` and `(440, 192)`. Create fresh netlist and layout objects each time.
- [ ] In `mountEditor()`, load the preset only for the exact query value `half-adder`. On explicit launch pass all ordered recoveries to the editor as inactive and preserve the original workspace ID. For ordinary startup keep the existing recovery selection. If preset loading rejects, mount the blank editor and expose the reason as an alert near the canvas. Pass `initialExample` and `initialNavigationError` into workspace initialization so startup and in-editor behavior share the same metadata and feedback.
- [ ] In `openHalfAdder()`, require an idle, empty draft with a clean active baseline, no saved circuit or conflict, and no existing navigation. Use the existing pending navigation and `changeDraft` paths. Record the loaded draft as the baseline only after `openDraft` resolves. Keep inactive drafts and workspace identity. Restore canvas scroll to the origin and use the `FocusTarget` path to focus `A` when the pending state clears. Show the **Add component** and **Try a half adder** actions within the viewport, above the scrollable canvas surface. Keep existing double-click, right-click, and `A` interactions. Put “Turn on A and B. Watch Sum and Carry.” beside the outputs when the active draft retains the example netlist. Compare its netlist reference to the original example netlist so local layout changes and input toggles keep the hint.
- [ ] Rerun the unit and targeted Firefox tests. Expect the truth table, clean baseline, failure fallback, and recovery cases to pass. Commit `feat: open a half-adder example in the browser editor` when executing this plan.

## Task 2 — Redesign the home page and connect the setup guide

**Files** — Modify `docs/index.html`, `README.md`, `ui/src/editor/components/workspace-dialog.tsx`, and `ui/test/firefox.test.mjs`.

**Interfaces** — Home page links **Try a half adder** to `./editor.html?example=half-adder` and **Open blank editor** to `./editor.html`. Setup sections have IDs `save-circuits` and `mcp-setup`. The pairing dialog links to `./index.html#save-circuits` with `target="_blank"`, `rel="noopener"`, and visible “opens in a new tab” text.

- [ ] Add `Firefox starts the first-run flow from the home page` and `Firefox saves an edited example after consulting setup`. Verify both editor links and guide anchors work under the Pages prefix. At 390 CSS pixels use a same-origin test iframe to verify both input switches fit the editor viewport and both named outputs are readable, then activate the inputs and assert `{ Sum: "0", Carry: "1" }`. Verify setup link text and switch to its new tab, assert `#save-circuits`, then return to the original tab. Pair an existing test companion, save a moved example as `first-half-adder`, reopen it, and compare its layout and declared signals. Check download link names and package files from the build. Update `openEditor({ fromSetupPage: true })` to use **Open blank editor**.
- [ ] Run `npm run build:site && node --test --test-name-pattern='first-run flow|edited example after consulting setup' ui/test/firefox.test.mjs`. Expect missing home actions or guide links to fail.
- [ ] Rebuild `docs/index.html` around the approved two-action hero and static schematic. Draw `A`, `B`, XOR, AND, `Sum`, and `Carry` with the same connections as the preset. Keep reading order and links useful at 390 CSS pixels. Under **Save circuits to a folder**, document desktop Firefox, Node.js 20.19 or later, the `.tgz`, the folder choice, the two absolute path placeholders, and the companion command. Add copy feedback and preserve selectable text for manual copy. Follow with the existing pairing and device-access instructions. Under **Use with an MCP client**, keep all four existing client instructions and artifacts, the example prompt, and the workspace pairing link. Keep the home page usable as a static file.
- [ ] Link **Circuits** directly to the save guide in a new tab. Update the README’s first-run and setup links to name the two new actions and the save and MCP guides.
- [ ] Rebuild and rerun the targeted Firefox tests. Expect both new workflows and the built download checks to pass. Commit `feat: lead the setup site with a working circuit` when executing this plan.

## Task 3 — Color unknown bits and failure reports

**Files** — Modify `ui/src/editor/{editor.css,components/outputs-panel.tsx,components/status-bar.tsx,components/workspace-dialog.tsx,components/subcircuit-navigation.tsx}` and `ui/test/firefox.test.mjs`.

**Interfaces** — Use `.signal-unknown` for `X` in the output report and `.report-error` for failure text. Scope both to report surfaces. Keep `#status`, `#named-outputs`, `#workspace-error`, and `#workspace-status` stable for existing callers and test selectors.

- [ ] Extend the half-adder test to assert that a disconnected `Sum` has one `X` span and that `Carry` stays numeric. Extend the bus test with input `10X001X0` through a width-8 input to output. Assert the output’s exact `textContent` and exactly two `.signal-unknown` spans. Extend the broken linked circuit test to check `.report-error` and the existing reason when simulation pauses, and plain output values when it recovers. Use a valid-format wrong pairing code against a running test companion, then pair correctly and attempt a duplicate saved-circuit name. Assert both errors retain their messages, controls, and status semantics. Assert a reported save conflict retains its recovery actions.
- [ ] Run `npm run build:site && node --test --test-name-pattern='half-adder example|undriven lane|broken linked circuit|failure reports|two MCP save conflicts' ui/test/firefox.test.mjs`. Expect the new report assertions to fail.
- [ ] Give known values their existing styling. For unknown values, wrap each `X` and preserve character order and accessible output text. Derive error appearance from `simulationProblem`, `simulationError`, workspace feedback kind, save-conflict state, and navigation errors. Keep the status reasons and recovery controls in place. Announce new failures using alert semantics without moving focus or announcing each tick of playback. Set both colors against the actual report backgrounds in light and dark modes. Check at least 4.5:1 contrast for the small output and status text.
- [ ] Rebuild and rerun the targeted Firefox tests in both color schemes. Check the first-run visual at desktop and narrow widths, keyboard focus, copied commands, and exact output strings. Commit `feat: distinguish unknown signals and failures in reports` when executing this plan.

## Release verification

- [ ] Run `cargo test --locked`, `npm test`, `npm run test:firefox`, and `git diff --check`. Confirm that the first-run tests, existing workspace conflict tests, and existing MCP workflows pass.
- [ ] From the built site with the companion stopped, complete the [acceptance walkthrough](../specs/2026-12-11-first-run-milestone-design.md#acceptance-walkthrough). Exercise the save guide from an edited example, reconnect in the same editor tab, and record the saved circuit’s observed layout and initial values. Record any environment-specific verification limitations with the implementation result.
