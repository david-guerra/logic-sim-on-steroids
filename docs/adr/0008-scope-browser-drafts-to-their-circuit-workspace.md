# Scope browser drafts to their circuit workspace

Opening a subcircuit keeps the parent’s browser draft available and opens or reuses the saved circuit’s own draft. The editor keeps one draft for each saved circuit in the tab’s active circuit workspace. Each draft has its own base revision, so saving the opened circuit can use the existing stale-revision check while leaving other drafts available. Reusing the draft across placements makes sense because those placements refer to the same saved circuit.

The paired editor obtains a stable, opaque workspace identifier from the companion to associate drafts and conflict recovery with their original folder. Reconnecting after a companion restart recognizes the same folder. Two different folders have different workspace identifiers even if they contain copies of the same saved circuits and revisions. The editor asks before discarding drafts to switch workspaces. This avoids treating the saved circuit ID and revision as proof that the companion is serving the same folder. The workspace identifier lives outside the saved-circuit format.

Every draft with unsaved work is stored in the tab's session storage with its base revision and workspace identifier, whether or not its save met a conflict. After a reload it still belongs to the folder it came from.

## Considered options

- **Use the selected placement as the draft’s identity.** Different placements of the same saved circuit could accumulate conflicting drafts for a single save target.
- **Use the pairing code as the workspace’s identity.** A restart issues a new code, so it would also break association with drafts from the same folder.
- **Use a stable identity from the companion.** This supports reconnecting to the same folder and prevents drafts from silently following matching circuit IDs into a different folder.
