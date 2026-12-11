# Milestone 7 — Open and run your first circuit

From the project home page, a first-time visitor can open a half adder and see its outputs change with two input toggles. The browser editor runs the example immediately using its existing simulator. Visitors who want to start from scratch, save to a folder, or set up MCP can follow those paths from the same page.

## Approaches considered

- **Start with a circuit in the editor.** The chosen approach gives visitors a real circuit to run, inspect, edit, and save. It adds a small example and a clearer home page while using the existing editor and companion.
- **Redesign the existing setup page around installation.** This would address the page’s appearance and make commands easier to find. The first experience would still center on setup, and opening the editor would still begin with an empty canvas.
- **Simplify companion installation first.** This would help people who already know they need shared saves. It would take more work across local packaging, browsers, and the pairing workflow, and the existing simulator can already deliver a first run in the browser.

## Home page and setup guides

Open with the product name, one sentence about drawing and simulating logic circuits in the browser, and two links. Give **Try a half adder** the visual weight of the primary action and place **Open blank editor** beside it. Use a static view of the same half-adder schematic in the hero for context. It should look like the circuit the visitor opens. Keep the hero usable on a narrow screen, with the two actions before the schematic in reading order.

```text
LogicSimOnSteroids
Draw and simulate logic circuits.      Half-adder schematic
[Try a half adder]  Open blank editor

Save circuits to a folder
Use with an MCP client
```

Use the editor’s monochrome palette and dotted grid for the schematic. Use the existing editor type stack for headings and body text and its monospace stack for values and commands. Give the two setup guides clear headings with direct links. Use the same light and dark scheme as the editor and a visible focus outline for links and copy buttons. [W3C guidance on visible focus](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html)

- **Save circuits to a folder.** Show the supported browser, Node.js requirement, companion package download, and folder choice before the command. Provide a copy button and explain the two path placeholders next to the command. Follow with the existing **Circuits** pairing steps. Explain how to retry if the browser blocks local device access. In **Circuits**, link directly to this guide with a visible “opens in a new tab” cue so the user can return to the same draft. [W3C guidance on new tabs](https://www.w3.org/WAI/WCAG21/Techniques/general/G201)
- **Use with an MCP client.** Let visitors find instructions by client for Claude Desktop, Cursor, VS Code, and Claude Code. Put each download, command, or configuration beside its own prerequisites. Keep the half-adder prompt with these instructions. Link to the shared workspace pairing instructions for people who want MCP to work with their saved circuits.

The home page, editor, and downloads continue to ship from the static site. Commands, installation, and pairing use the existing companion and MCP entry points. [Companion decision](../../adr/0003-route-shared-saves-through-a-local-companion.md)

## Example circuit

Ship one example circuit with two one-bit inputs named `A` and `B`, an XOR feeding `Sum`, and an AND feeding `Carry`. Both inputs have a declared initial signal of `0`. On a desktop viewport, show the full schematic at launch. On a narrow viewport, put both input controls in the initial canvas view and let visitors read `Sum` and `Carry` in the named output panel. Visitors can scroll the canvas to inspect the rest of the circuit. Show “Turn on A and B. Watch Sum and Carry.” beside the outputs until the visitor edits the netlist.

**Try a half adder** on the home page opens the editor with a fresh browser draft. If that tab has conflict recoveries, the example opens on the canvas and the recoveries stay available in **Circuits** under their existing workspace rules. **Open blank editor** uses the normal editor startup, including automatic conflict recovery when present. Offer **Try a half adder** on a pristine blank canvas, beneath the primary **Add component** action. For an in-editor launch, move keyboard focus to the first input after loading. Both entry points use the normal editor model and simulator. If the example cannot load, show an error and provide access to the blank canvas and to **Circuits**. [Domain glossary](../../../GLOSSARY.md)

The example is immediately editable. The initial layout and netlist are the draft’s baseline, so a visitor can leave an untouched example without a warning. A layout or netlist edit triggers the normal unsaved-draft behavior. Input toggles change only the simulation state. If the visitor pairs with a circuit workspace and saves, **Circuits** creates a saved circuit with its own identity using the existing save flow. The provided example remains available from a fresh launch.

## Signal and failure reporting

- **Known signals.** Display `0` and `1` in the same neutral foreground as ordinary output values.
- **Unknown signals.** Use amber on the `X` character in a named output, including each unknown bit in a mixed bus value such as `10X001X0`. Keep the characters intact so the value reads the same when selected or read by assistive technology.
- **Failures.** Use red and retain the explanatory text in the existing simulation status and workspace feedback. Cover a failed or paused simulation, a failed pairing attempt, and a rejected save. Keep recovery actions available where the failure occurs. When simulation is unavailable, the named output panel continues to show its unavailable message in place of live values.

Keep the schematic monochrome. Preserve its line weights and dashes and the `0`, `1`, and `X` statuses in the legend. Choose foreground tones that meet WCAG AA text contrast on their actual backgrounds in light and dark modes. Expose action failures and copy feedback to assistive technology with appropriate status semantics. Keep the named output values available to read during playback without announcing every clock step. [W3C use of color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color) · [W3C status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) · [W3C contrast minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

## Acceptance walkthrough

1. Start from the built site in a fresh browser session with the companion stopped. Open **Try a half adder** by mouse and by keyboard. Confirm `Sum = 0` and `Carry = 0` initially, `Sum = 1` and `Carry = 0` with either input alone, and `Sum = 0` and `Carry = 1` with both inputs on. Repeat at a narrow viewport, such as 390 CSS pixels wide, with both input controls and the named outputs in view. Check that the home page exposes both editor actions and both setup guides at that width.
2. Use **Open blank editor**, add a component, and verify that the example action disappears. In a separate pristine blank editor, launch the example and edit its layout. Confirm that the edit participates in Undo and the existing draft warning. Open a fresh example and confirm it starts at the provided layout and initial signals. Verify that conflict recoveries are still available in **Circuits** after an example launch.
3. Edit the example and open the save guide from **Circuits**. Follow the guide in desktop Firefox to start and pair the existing companion, then return to the same tab and save without losing the edit. Reopen the saved circuit and confirm the layout and declared initial signals. Check that each documented MCP client still has working download links and copyable installation instructions.
4. Disconnect the wire feeding `Sum` and verify that the output reads `X` with amber styling while `Carry` still updates. Open a bus output with a mixture of known and unknown bits and check the same rule. Exercise a simulation failure, failed pairing, and rejected save. In light and dark modes, verify that each failure has readable red feedback and an explanation, and that keyboard focus remains visible. Confirm that the existing circuit and workspace regressions still pass.

The exact example URL, asset format, color values, and breakpoint are implementation decisions. Shared save formats, simulation semantics, and MCP contracts follow their existing definitions.
