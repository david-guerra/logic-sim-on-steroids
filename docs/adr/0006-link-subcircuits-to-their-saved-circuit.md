# Link subcircuits to their saved circuit

A subcircuit refers to its saved circuit by circuit ID and always uses that circuit's latest saved revision, so a fix to an ALU reaches every placement of it. Opening a subcircuit to edit it says how many placements the change affects. It also offers to edit only this one, which makes a separate copy, a new saved circuit with its own ID that only this placement uses. Only the open circuit is copied, and only its direct parent changes its link. When that parent is shared too, the user can save it for every use or make it independent in turn. Edits never ask, change by change, whether to apply everywhere.

A circuit cannot contain itself directly or through other subcircuits. The component picker hides saved circuits that would create such a loop, and validation rejects one that arrives another way. Removing or renaming a saved circuit's INPUT or OUTPUT component would disconnect wires in circuits that place it, so the companion refuses to save such a change. Not built yet: the editor lists those wires and removes them only after the user confirms.

## Considered options

- **Copy on placement.** Each placement freezes its own copy. It is simpler, but every fix must be repeated by hand, which does not scale to CPU-sized designs.
- **Ask on every edit.** A prompt to apply a change everywhere or only here interrupts mouse-first editing. A placement that differs is a different circuit, so it gets its own identity instead.
- **Copy the whole path.** Copying every circuit between the placement and the top of the path keeps a change to one place in a single step. It also leaves copies nobody asked for, repeats them on the next edit, and cuts the path off from later fixes to circuits the user didn't change.
- **Pinned revisions.** Placements that keep the revision they were placed with are safer against surprise changes, but every parent then needs a manual update to pick up a fix.

## Consequences

A circuit's behavior can change while its own revision stays the same. A test trace therefore identifies the revisions of the subcircuits it used as well as the revision of the circuit it tested.

Milestone 3 resolves the latest revisions on open, Refresh, and at the start of an MCP test. Its first release uses the workspace to open a shared saved circuit for editing and blocks saves that would break wires in a saved dependent circuit. The [milestone design](../superpowers/specs/2026-12-07-linked-subcircuit-adder-design.md) describes this first release.

The companion counts direct placements from the authored netlists of saved parent circuits. It returns these counts with resolved circuits and advertises support at pairing. The editor uses the counts when opening a saved circuit from a placement.
