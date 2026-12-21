# 5.5.7: last workspace fixes before increment 6

Date: 2026-12-21. Baseline: `f5920ee` on `feature/hybrid-editor-shell`.

After 5.5.6, two read-only reviews ran on Claude Sonnet 5.6: one compared the editor with
`docs/research/hybrid-workspace.html` and looked for better UX, the other looked for new code where an
existing component would have done. The coordinator checked the findings below against the code or
screenshots. The user approved this scope, including deleting the prototype.

## Scope

| # | Problem today | Result we want |
|---|---|---|
| 1 | A circuit that was still fitted when you left it no longer refits when you return. `CanvasView.capture()` keeps the zoom and centre but not the fitted state. Example: Dense sheet, then CPU Program, then Dense sheet again; opening Signals and Library leaves 28% and clips it. A view left at 1280px and reopened at 390px is clipped too. | A view left fitted comes back fitted, at the current size, and keeps refitting. A view the author panned or zoomed comes back as they left it. The same holds for nested Back. |
| 2 | On a phone, the Signals sheet covers the half adder's AND gate and part of Carry, with empty canvas above. | While the view is fitted, the circuit fits in the space above the open sheet, and refits when it closes. A view the author moved is left alone. |
| 3 | At 390px, selecting a gate wraps the selection bar and leaves the × alone on a second row. | A gate's bar fits one row at 390 and 360 with 44px targets. Longer bars may wrap, but never leave × alone. |
| 4 | The first save opens the workspace dialog with focus on the page body, because the name field is disabled while the list loads. The dialog stays open after saving. | Save puts focus in the name field, and a successful save closes the dialog when Save opened it. Errors, conflicts and pairing keep it open. Opening Circuit workspace from the menu still behaves as it does now. |
| 5 | In a nested circuit the row says "4 placements". That a save changes all of them is only in a tooltip. | The row says it in a few visible words. |
| 6 | Filled main buttons are near-black. The approved mockup makes them blue. | `--color-primary` uses the action colour, with readable contrast in light and dark. |
| 7 | An old design prototype is still in the source tree and is the only user of three replaced interface parts. | All of it is gone. See below. |
| 8 | The quick picker and the dock draw the same parts with different icons. | One set of labels and icons, the dock and library's. The picker keeps its order, keys and `data-place` hooks. |

Also in `component-library.tsx`, "Choose a component to place." is rendered twice with the same text; keep one.

### Item 7

- `ui/src/editor/workspace-prototype.tsx`, `workspace-prototype.css`, `schematic-prototype.tsx`,
  `ui/workspace-prototype.html`, the `prototype:workspace` script, and the prototype mode in `ui/vite.config.ts`.
- Only the prototype uses: `SignalStrip` and its CSS, `CanvasTools`, `sheetOpenerOf` and `SheetOpener`,
  `ShortcutsPanel`, `groups` and `ComponentChoice.group`.
- Leftovers that follow: optional props that are always passed, `openPickerHere` if nothing reaches it, the
  old non-modal shortcuts branches in `editor-app.tsx`, and the unused `more` and `pulse` icons.
- Keep what the editor still uses from the same files, such as `Bits`, `BusNumbers`, `PinButton`, `LiveInput`,
  `ZoomControls` and `SimulationControls`.
- `docs/research/` stays as it is, including the mockup. Its links to the prototype files will break; git history
  still has them.

## Later

- **Next, on its own:** list unsaved drafts in Library, Saved circuits, and drop the duplicate circuit list from the
  workspace dialog. The conflict label and recovery actions need a home first.
- **Increment 6:** a drawn preview of a saved circuit in the library, in place of the pin list.
- **Its own issue:** renaming and deleting saved circuits.
- **Nice to have:** dragging a part from the dock or library onto the canvas.
- **When those panels next change:** share the side panel shell and tab switching between Library and Signals.

## Decided against

- A side drawer for Signals on phones: it would cover the circuit too.
- Merging Play and Step in the header and History.
- Sharing the menus' arrow-key and outside-click handling: each differs for a reason.
- Drawing grid dots left of or above the sheet's origin: nothing can be placed there.
