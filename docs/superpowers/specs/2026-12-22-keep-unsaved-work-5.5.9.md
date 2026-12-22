# 5.5.9: keep unsaved work across a reload

Date: 2026-12-22. Follows 5.5.8, before increment 6.

## Problem

Only drafts from a save conflict survive a reload. Every other unsaved draft is lost after a browser warning. Drafts that are not open are listed only in the Circuit workspace dialog.

## Result we want

**Drafts come back after a reload in the same tab**
- Every draft with unsaved work comes back: untitled or saved before, open or not. The one that was open is open again.
- A draft keeps its parts, wires, layout, linked definitions, typed name, and the saved circuit, revision and workspace it started from.
- Undo history, live input values, clock state, zoom and the path of parent circuits are not kept. The simulation starts fresh.
- Drafts are stored as the author edits, so a crashed or killed page also keeps them where the browser restores the tab.
- A draft is stored only while it has unsaved work. Saving it, discarding it or undoing every change removes it. An untitled draft with no parts is not stored.
- Closing the tab still loses drafts, so the browser warning before leaving stays. Keeping work beyond the tab is issue #32.

**Saving a draft that came back**
- The editor is not paired after a reload. Save asks for the pairing code, as today.
- In the same workspace, Save updates the original circuit from its original revision. If the circuit changed meanwhile, the existing conflict flow applies.
- In a different workspace, the existing "Discard and switch" or "Keep draft" question applies. A draft never follows a matching ID into another folder.

**Try a half adder**
- Reloading an edited example brings the edited draft back, even though the address still asks for the example.
- Opening the example link while an untitled draft with unsaved work is stored opens that draft, not a fresh example, and says why in plain words. There is one untitled draft at a time, and it is never dropped silently.
- With no stored untitled draft, the link opens a fresh example as today. Other stored drafts stay listed.

**The library lists unsaved drafts**
- The Saved circuits tab lists drafts that have no row of their own, such as an untitled one, and opens them the same way the Circuit workspace dialog does. It does so before pairing too.
- Saved circuits with unsaved changes keep their "Unsaved" mark.
- On a phone the list still leaves room for the saved circuits.

**Discarding a draft**
- Until now a reload was the way to throw edits away, so there must be a clear way to do it.
- The author can discard any unsaved draft, open or not, after confirming. Only that draft is affected.
- Discarding the open draft goes back to its last saved revision, or to a blank circuit if it was never saved. If going back needs the workspace and the editor is not paired, it says so and keeps the draft.

**When storage fails**
- If the browser refuses to store a draft (full or disabled), editing goes on and the author is told that this draft would be lost on a reload. The message goes away once storing works again.
- A stored draft that is damaged or can't be opened never stops the editor from starting, and never takes other drafts with it.

## Rules

- Extend `ui/src/editor/workspace/draft-recovery.ts` and keep using `sessionStorage`. One mechanism for conflict drafts and ordinary drafts, not two.
- Conflict drafts stored by the current and older editors must still come back.
- No change to the saved circuit format, the companion protocol, the engine, wire routing or layouts. No new dependencies.

## Not part of this

Keeping drafts after the tab closes, sharing drafts between tabs, autosaving to the folder, downloading or opening files (#32), and several untitled drafts at once.
