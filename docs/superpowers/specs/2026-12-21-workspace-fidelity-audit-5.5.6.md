# Workspace fidelity audit and 5.5.6 scope

Date: 2026-12-21. Baseline: `e06d276` on `feature/hybrid-editor-shell` (increment 5.5 committed).

Compares the production editor (`ui/editor.html`) with the approved reference
`docs/research/hybrid-workspace.html` after increment 5.5. The audit was read-only.

> The user asked for Sol 6.1 high. Codex hit its usage limit, so the audit that finished ran on
> Claude Opus 5.5 (thread "Pre-5.5.6 full workspace fidelity audit"). Screenshots are in
> `/Users/davidguerra/.t3/userdata/browser-artifacts/`. Outside the repo, so they may be cleaned up.

Method note: over http the reference renders in an 866px frame that clips the dock. Add its
`full` class (its file:// mode) to compare at real viewport sizes.

## Findings

### Behaviour (fix first)

1. **The drawing doesn't refit when the canvas resizes.**
   - A: at 1280 with the half adder and the library open, opening Signals shrinks the canvas to
     754px. Zoom stays at 200% and A, B, Sum and Carry are clipped. The reference refits.
     (`localhost-mxx1gxkc-8c7e6afb.png` vs `127-0-0-1-mxx1h7gt-16ab55d8.png`)
   - B: load at 390 wide (Fit gives 71%), resize to 1280. It stays at 71% until F is pressed.
     (`localhost-mxx1htfn-d6f0e4ed.png`)
   - Rule: if the user hasn't panned or zoomed since the last fit, refit when the canvas resizes.
2. **Phone (390): pins too small to tap, chrome too tall.**
   - Pin hit areas at Fit are 8×8px (reference 21×21).
   - Header is two rows (98px) and footer 64px, leaving 682px of canvas. Reference: one 50px
     header row, 794px canvas. (`localhost-mxx1hgev-0a2b825a.png` vs `127-0-0-1-mxx1hizc-1848a729.png`)

### Visual fidelity

3. **Title.** Production: 256px button with two lines ("Half adder" / "Unsaved draft"), chevron at
   x≈284, accessible name "Circuit menu", and an `h1` plus `role=status` inside the button.
   Reference: compact "Half adder ▾" with "•" after the title when dirty.
4. **Toolbar.** Production has a labelled "+ New" and an "R" key badge on reset. Reference has
   an icon-only "+", a divider before undo/redo, and an icon-only reset.
5. **Title menu.** Production has no icons, a different item order, "⌘+S", and no hints for `/`
   (open) or `?` (shortcuts). (`localhost-mxx1f952-354fca95.png` vs `127-0-0-1-mxx1f8jo-a6190ed5.png`)
6. **Nested header** (checked from source, `subcircuit-navigation.tsx`). Reference:
   "4-bit adder › [U0] Full adder ▾" with a 36px bar below. Production: a separate row with an
   outlined "Back" button, bold name and a long placements sentence. The header shows only the
   child name. (`127-0-0-1-mxx1g21i-192cf584.png`, `127-0-0-1-mxx1fybe-99309aed.png`)
7. **Inputs look the same as outputs.** Reference inputs are blue (light blue fill, blue border
   and digit at 0; solid blue at 1). Production inputs and outputs are identical in both themes.
   (`localhost-mxx1gnxv-2d90023c.png`)
8. **Drawing extras.** Production adds a "0"/"1" value label beside every gate and a dot at every
   wire end. The AND selection box overlaps its "0" label. Reference: dots only at junctions and
   pins; values via wire weight and a hover tooltip ("xor · 1", `127-0-0-1-mxx1i4u7-dd0b487a.png`).
9. **Selection bar is long.** With an input selected it is 817px: "A · 1 bit · Disconnect wires
   to change width · Initial signal [0] · Inspect · Duplicate · Toggle · Rename · Delete".
   Reference: short bar, inline name, one primary action, icon buttons.
10. **Persistent 32px status footer** (legend plus "AND selected."). Reference has none.

### Low priority

11. Library section headings don't collapse (reference has chevrons).
12. Signals: production is 280px with Live/History tabs beside the title; reference is 246px with
    a segmented control. Input rows have outlines, output rows don't.
13. Blank editor: "Try a half adder" is dark text (reference: blue "Explore the half adder" link),
    and production opens the library by default on a blank circuit.
    (`localhost-mxx1ib8b-c44e68bc.png` vs `127-0-0-1-mxx1ibsq-0555ce35.png`)
14. Zoom label size: no change needed.

### Keep (production behaviour, not differences)

Circuit workspace, Setup and Refresh subcircuits in the menu; save and conflict state; the Save
button when dirty; the aria-live status; the fuller shortcuts dialog; "Why this value?" and Follow
source in Signals; dark mode.

### Not verified by the audit

Nested view in a browser and new/save/open dialogs with a paired workspace; History, clock play
and step; touch wiring and placement; keyboard focus order; Signals and Library as phone sheets;
the Tauri shell.

## 5.5.6 scope (KISS)

| # | Change |
|---|---|
| 1 | Refit on canvas resize while the view is still "fitted" (no pan or zoom since last fit). Covers panels, window resize, rotation. |
| 2 | Minimum on-screen pin hit size that doesn't shrink with zoom, without making adjacent pins ambiguous (nearest pin wins). Single-row phone header like the reference (title+chevron, icons for new, undo/redo, reset, Signals). No legend in the phone footer. |
| 3 | One-line title with the chevron beside it; button's accessible name is the circuit name. Dirty shown as "•". Conflict shown inline in red only when present. Live region moved out of the button. |
| 4 | Icon-only "+" new, divider before undo/redo, icon-only reset. Shortcuts stay in tooltips and `aria-keyshortcuts`. |
| 5 | Menu: 16px icon per item, key hints formatted "⌘ S", `/` and `?` hints, reference order. Production extras (Circuit workspace, Setup, Refresh subcircuits) below a divider. No "Changes stay in this preview" footnote. |
| 6 | Nested header: parent as a crumb button using the existing `back` action, "›" separator, U0 chip only if the instance label is already available. Row below shortened to "N placements". |
| 7 | Input bodies use blue tokens (CSS only), contrast checked in dark mode. |
| 8 | Remove per-gate value labels (or show only on hover/selection); dots only at junctions. Fix selection box overlapping labels. |
| 9 | Short selection bar: icon buttons with tooltips for Duplicate and Delete; width hint moves to Inspect. |
| 10 | Status footer becomes a screen-reader-only live region; legend moves to Signals or the shortcuts dialog. Errors and conflicts stay visible. |
| 11–13 | Collapsible library headings, Signals segmented control and consistent row outlines, blue blank-editor link, library closed by default on a blank circuit. |

### Out of scope

- Router, pin coordinates, lead length, saved layouts and example layouts (router frozen).
- Rotation (deferred).
- Placements dropdown, "Inputs from U0", Make independent, "Used by…" (increment 6).
- Simulator, save format, MCP behaviour, new dependencies.

### Must stay reachable

Pairing/Setup, conflict recovery, draft recovery, Save when dirty, Fit, clock count and selection
actions at short phone sizes, keyboard and 44px touch targets.

## Verification

- A separate test agent owns all new and changed tests, fixtures and benchmark assertions
  (AGENTS.md), and verifies behaviour and rendered results independently.
- After implementation, a separate external agent repeats this audit against the reference and
  covers the "Not verified" list above, using a disposable paired workspace.
