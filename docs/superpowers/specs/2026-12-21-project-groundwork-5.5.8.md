# 5.5.8: project groundwork before increment 6

Date: 2026-12-21. Starts after 5.5.7. Then the branch is pushed as a draft pull request.

A read-only audit on Claude Sonnet 5.6 looked at the architecture, data formats and how well agents can work here.
The coordinator re-checked each finding below against the code and GitHub. The user approved these five.

## Scope

| # | Checked today | Result we want |
|---|---|---|
| 1 | `pages.yml` runs on every push to `main` without waiting for CI. On `f05ba9b` and `4666534` CI failed and the site was still published. | The site is published from `main` only after CI passes for that same commit. A manual run stays possible. |
| 2 | Both of those commits have the same file tree as a pull request that passed, so the tests were unreliable. The clock name check is already fixed on this branch with `expectName`. The MCP viewer test still looks up `#view` right after switching frames, with no wait. | The viewer test waits for the viewer to load. |
| 3 | The companion skips damaged files, files with a newer format version and files over 256 KiB without saying so. Copying a circuit file inside the folder makes every request that reads the workspace fail with 409, even opening an unrelated circuit. Cause: `scan()` in `server/src/circuit-workspace.ts`. | See below. |
| 4 | The commands and the port 43167 warning are in `CONTRIBUTING.md`, but `AGENTS.md` doesn't point there. A new checkout can't type-check or run all unit tests until the engine has been built. | A new agent finds setup, the quick checks, the full checks, and the rule that suites using the port can't run at the same time. `AGENTS.md` stays short and links to `CONTRIBUTING.md` instead of repeating it. |
| 5 | The frozen router, deferred rotation and wiring choices are written down only in one agent's private notes. The approved mockup is not in git. | A short "Settled for now" section in `docs/product-scope.md`, which every agent already has to read. `docs/research/hybrid-workspace.html` is committed; the other research files stay out. |
| 6 | `docs/product-scope.md` says MCP clients can create saved circuits. The tools can list, inspect, replace one wire's driver, and test. Shipped milestones are still described as "will". | The text matches what exists. Creating circuits through MCP stays on the roadmap, marked as not built. |

### Item 3

- One bad file never affects the other circuits.
- Files that share a circuit ID are all left out, since we can't tell which one the author means. Everything else keeps
  working. Nothing is deleted, renamed or rewritten.
- The library's Saved circuits tab and MCP `list_circuits` say which files were left out and why, in plain words: damaged,
  made by a newer version, too large, or the same circuit as another file.
- Only `.json` files count. Unrelated files are not reported.
- Existing rules hold: a valid file wins over an invalid flat one with the same ID, saves never overwrite a skipped file,
  and stale saves are still rejected.
- The published editor and a downloaded companion can be different versions, so an older editor must keep working with a new
  companion and the other way round.

### Settled choices to write down (item 5)

- **Wire routing:** wires are routed automatically and saved circuits store connections only, because MCP agents write
  connections without shapes. The router is frozen. Fix crowded areas by moving parts. Stored wire shapes may come much later.
- **Rotation:** postponed. Positions are strictly `{x, y}`, so it needs a format change and an ADR first.
- **Wiring differs from the mockup on purpose:** a click on a connected input picks up its wire end; a wire drawn from an
  input can end on another wire; a part attached from a wire released on empty canvas lines up with the row when close.
- **Accepted gaps:** screen readers don't hear a focused pin's live value, and there is no keyboard way to attach a part
  from a wire released on empty canvas.

### Small leftovers from 5.5.7

- In "Keep your untitled draft?", "Discard untitled and create new" is the filled blue button. "Save untitled draft"
  should be the one that stands out.
- The quick picker opens underneath the zoom controls, which cover its first item. It should open on top.
- `signal-strip.tsx` no longer contains a strip. Rename it after what it holds.

## Later

- **Straight after this:** keep unsaved work across a reload, and list unsaved drafts in the library. Today only drafts
  from a save conflict survive a reload; for the rest the browser just warns before leaving. See also issue #32.
- **Before the next saved format change:** a protocol version between the editor and the companion.
- **When convenient:** one test that the copied circuit rules agree (Rust, `circuit.schema.json`, `circuit-pins.ts`,
  `tools.ts`); a way to run part of the Firefox suite, then splitting that file; Dependabot, `cargo fmt` and `clippy` in CI;
  taking pieces out of `editor-model.ts` when working in it; saved circuits in the Claude Desktop bundle.

## Decided against

Monorepo tooling, generated schemas, coverage targets, a large documentation tree, and custom architecture linters.
