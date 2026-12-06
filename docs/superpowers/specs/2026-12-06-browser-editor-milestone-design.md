# First browser editor milestone

Build a half adder in a browser tab, save it to a local circuit workspace, reopen it with its layout, and edit and test the same saved circuit through MCP. The user can work in either client and recover an edit that loses a race to save.

## Browser and v1 scope

The browser palette includes `INPUT`, `XOR`, `AND`, and `OUTPUT`. The user can place, move, and delete components, connect and remove wires, and toggle inputs to see wire and output values update immediately. Rust/WASM runs the simulation in the tab and supplies the same netlist validation rules used by MCP. Browser authoring of sequential circuits and clock stepping are later milestones.

The v1 `simulate(circuit, input_sequence)` and `show_circuit(circuit)` tools retain their bare-netlist contracts. The bundled inline viewer remains interactive in existing hosts, including its inputs and clock controls. These capabilities work with the companion stopped.

## MCP editing and testing

The first milestone creates saved circuits in the browser. The new MCP operations list and inspect saved circuits, make targeted wiring edits, and test a saved circuit against an input sequence with expected outputs. Each test trace identifies the saved revision it evaluated. Creating saved circuits through MCP follows in a later milestone.

## Shared files

One versioned JSON file holds the stable circuit ID, netlist, and positions keyed by component ID. Declared initial signals travel with the netlist. Live simulation state and test runs stay outside the file. Reopening starts a new simulation using the saved initial signals. See [the saved circuit format decision](../../adr/0001-wrap-the-netlist-in-a-saved-circuit.md).

GitHub Pages serves the static editor, which can draw and simulate before connecting. For shared files, the user connects the page to the companion bundled with the local install. The companion serves a single user-selected circuit workspace over a local connection. The browser and stdio MCP server both list and open circuits by ID through the companion. A rename within that folder keeps the circuit ID. See [the companion decision](../../adr/0003-route-shared-saves-through-a-local-companion.md).

The companion is the sole writer for shared saves. A save specifies the revision it is based on. The companion validates the candidate and coordinates the revision check and atomic file replacement so simultaneous requests against one revision can commit at most one change. A stale save reports a conflict. The browser retains the draft across reloads and offers to open the latest saved revision or save the draft as a separate circuit with a new ID. MCP returns the rejected edit for deliberate retry. See [the save conflict decision](../../adr/0002-reject-saves-based-on-stale-revisions.md).

## Approaches considered

- **GitHub Pages with a local companion.** The chosen approach keeps the editor hosted as static assets and coordinates shared writes on the user's computer. The connected workflow requires launching and pairing the companion and granting any browser loopback permission.
- **GitHub Pages with direct file writes.** A browser file picker can grant direct access. The browser and native MCP writer would still need a shared way to commit conditionally, since checking a revision before opening a write leaves room for a competing write.
- **Editor served by the companion.** Serving the editor and its local API together simplifies the browser connection. It moves the connected editing workflow to a locally served page.

## First release targets

Desktop Firefox is the acceptance browser for the connected GitHub Pages workflow. Run the half-adder walkthrough from the HTTPS GitHub Pages URL in a regular Firefox tab with its default settings. Verify that granting the site permission to access device apps and services enables pairing and shared saves. Verify that declining permission leaves the draft available and allows the user to retry connecting. See [Firefox's device access permission guide](https://support.mozilla.org/en-US/kb/control-personal-device-local-network-permissions-firefox).

Launch and configure the companion through the npm/npx install. Test the new saved-circuit tools with that setup. The Claude Desktop `.mcpb` package continues to support the v1 tools and inline viewer.

## Half-adder acceptance walkthrough

1. In the browser, place `A` and `B` inputs with declared initial values of `0`, an `XOR` for `Sum`, and an `AND` for `Carry`. Wire both inputs to both gates and wire each gate to its respective output. Move a gate to a recognizable position. Toggle through all four input combinations.
2. Save `half-adder.json`, reopen it, and verify that the wiring and layout return and the inputs start at `0`. Find and inspect that saved circuit through MCP using the same circuit ID.
3. Use a targeted MCP edit to replace the driver of `Carry` with the `XOR` output. Test the saved circuit with the truth table below. The trace reports the actual and expected outputs and identifies the failing rows. For example, `A=0, B=1` gives `Carry=1` with an expectation of `0`.
4. Restore the `AND` driver through MCP and verify that all four rows pass. Reopen the same circuit in the browser and verify that the original component positions survived both MCP edits.
5. From a common saved revision, move the `XOR` in the browser while MCP proposes a `Carry` rewire. Exercise both save orders. The first save commits and the second returns a conflict. With MCP first, reload the browser and recover the move as a draft, then save it as a new circuit without replacing the original. With the browser first, verify that MCP returns the rejected rewire for review and retry. Submit overlapping requests as well as sequential stale requests to verify the concurrency guarantee.

| A | B | Sum | Carry |
|---|---|---|---|
| 0 | 0 | 0 | 0 |
| 0 | 1 | 1 | 0 |
| 1 | 0 | 1 | 0 |
| 1 | 1 | 0 | 1 |

Repeat the existing bare-netlist half-adder calls with the companion stopped. Verify the `simulate` trace and open the inline view to toggle the inputs. Verify that renaming `half-adder.json` within the workspace preserves lookup by circuit ID.
