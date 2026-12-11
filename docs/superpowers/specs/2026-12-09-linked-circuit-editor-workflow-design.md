# Milestone 6 — Inspect and edit a linked circuit

Make it easier to follow a running circuit, edit one of its subcircuits, and return to check the result. The milestone starts with an editor connected to a circuit workspace containing the shipped 4-bit CPU. A first-time editor user should be able to complete the walkthrough from the editor with either a mouse or a keyboard.

## Approaches considered

- **Improve the connected editor workflow.** This is the chosen approach. The saved CPU already exercises stepping, buses, shared subcircuits, saving, and MCP verification. Use it to expose friction in those everyday tasks.
- **Improve first-run setup.** Making the example easier to launch would help users reach a connected editor. That work addresses installation and pairing. This milestone starts after pairing so it can improve editing itself.
- **Add capacity or optimize the renderer first.** Larger workloads could justify more engine or renderer work. The current dense-sheet run already meets its Firefox targets, so use those targets to check the new workflow and profile any regression. [Dense-sheet measurements](../../../examples/dense-sheet/README.md#before-and-after)

## Read named outputs

Show the active circuit’s top-level named outputs in a compact panel. The CPU shows `Accumulator`, `PC`, and `Halted` as soon as it opens. The values update on Reset, Step, and Play and remain readable while the user moves around the canvas. Use the existing binary bus and `X` representations. When simulation is unavailable, show that status in place of live values.

## Navigate through a placement

Offer **Open saved circuit** on a selected subcircuit. The opened circuit has its own draft and save action. Before editing, show how many direct placements of that saved circuit exist in the workspace and name their parent circuits. For example, the full adder shows **4 placements in 4-bit adder** and explains that changes also reach circuits that use the 4-bit adder. Compute the count from the placements authored in saved circuits. The option to edit just one placement remains a follow-up to the [linked subcircuit decision](../../adr/0006-link-subcircuits-to-their-saved-circuit.md).

Back returns one level at a time and restores the parent’s draft, undo history, canvas position, and selection, including the placement the user opened. Going from the CPU to the ALU to the adder and back twice takes the user to the CPU placement of the ALU. Choosing a circuit from **Circuits** starts a fresh navigation path and reuses that circuit’s browser draft if one exists.

Pause the parent’s playback on departure. On return, resolve the latest saved definitions and apply the existing refresh rules. Keep the parent paused. With unchanged logic, including a layout-only change in the linked circuit, restore the paused run. A saved logic change preserves live inputs and restarts clocks and flip-flops. If a changed definition invalidates the parent draft, keep the draft and use the existing paused repair flow. [Refresh and repair behavior](../../../README.md#place-a-saved-circuit)

## Keep drafts and saves independent

Keep one browser draft per saved circuit in the tab’s circuit workspace. Opening the same saved circuit from another placement reuses that draft. Keep an untitled draft available if the user opens a saved subcircuit from it. Netlist and layout changes affect save status. Clock playback and live input changes belong to the simulation run.

Show the current circuit’s name and save status beside its save action. Mark every circuit with unsaved edits in **Circuits** and let the user reopen it there. Saving a circuit commits only that circuit against its own base revision. Other open drafts stay available with their own save status. A parent uses the child’s saved revision, even while the child has an unsaved draft.

Warn before leaving or reloading the editor when any draft is dirty. Ordinary drafts live for the current editor session. Preserve each conflicted draft independently across a reload and retain the current choices to open the latest saved revision or save the draft as a new circuit. Keep the existing feedback when recovery storage is unavailable. Use the companion’s existing checks for stale revisions and edits that would break saved dependent circuits. [Save conflict decision](../../adr/0002-reject-saves-based-on-stale-revisions.md)

### Reconnect and switch workspaces

Keep one circuit workspace active per tab. Reconnecting to the same folder after a companion restart restores access to drafts associated with that workspace. If another folder is selected while drafts are unsaved, keep those drafts available until the user explicitly discards them to switch. A copied workspace can have the same circuit IDs and revisions as the original and still be a different workspace. The companion provides a stable workspace identifier to the paired editor. Use ordinary saved circuits and verify them through the existing MCP `test_circuit` tool. [Workspace identity decision](../../adr/0008-scope-browser-drafts-to-their-circuit-workspace.md)

When a user tries to pair an older companion that lacks workspace identification or placement counts, explain how to update it and keep the unpaired canvas available. Keep older recovery drafts available for review. After updating and pairing, offer to save each older draft as a copy when the editor cannot verify its original workspace.

## Acceptance walkthrough

1. In a paired desktop Firefox editor, open the 4-bit CPU. Find its three named outputs and use Reset, Step, Play, and Pause. Observe a falling-edge hold and the accumulator sequence `1110 → 0011 → 0010`, ending with `Halted` at `1`. Repeat the editing walkthrough using the keyboard. [CPU program and reference trace](../../../README.md#run-the-saved-4-bit-cpu)
2. Move a CPU component without saving. Open its `CPU Program` placement after the first instruction. Return without changing program logic and verify that the move, undo history, canvas position, selection, and paused accumulator value are still available.
3. Open `CPU Program` again and change `ADD 5` to `ADD 6` using the existing wiring actions. Go back without saving and verify the CPU still uses the saved `ADD 5` program. Reopen the program from **Circuits** and verify its rewiring is still present. Reopen the CPU, navigate back into the program, and save it. Back to the CPU picks up the new program, restarts its sequential state, and keeps the unsaved CPU layout change. Verify the new accumulator sequence `1110 → 0100 → 0100`. MCP `test_circuit` identifies the same CPU revision and the new program revision.
4. Open the full adder through a nested path and verify the direct placement count and parent name. Return one level at a time. Exercise a child layout-only save and confirm the parent’s paused run survives. Exercise a dependency change that invalidates a parent draft and verify the draft can still be repaired.
5. Create stale saves for two drafts by editing their saved revisions through MCP. Verify that each conflict preserves its draft, including after reload, and recovery of either draft leaves the other available. Restart the companion on the original workspace and reconnect. Try a copy of that workspace and verify the editor cannot update a circuit there from a draft in the original workspace, even if their circuit IDs and revisions match.
6. Attempt to pair the updated editor with an older companion and verify the update message and unpaired canvas. Load recovery data written by the previous editor, pair with the updated companion, and save the recovered draft as a copy. Verify that the copy receives a new saved circuit ID and that the original saved revision is still available.
7. Re-run the established dense-sheet Firefox benchmark. Keep the 100 ms p95 targets for wire starts and Pause and the 33 ms p95 targets for pan and zoom frame intervals. Profile any missed target before changing the implementation. Keep the saved-circuit and MCP walkthroughs passing. [Benchmark procedure](../../../examples/dense-sheet/README.md#firefox-measurements)

Panel layout, the exact control labels, and how the editor retains paused runs are implementation decisions.
