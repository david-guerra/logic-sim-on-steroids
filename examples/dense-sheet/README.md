# Dense sheet

From the repository root, build the local editor and generate a saved circuit in a new workspace.

```sh
npm run build:site
dense_workspace=$(mktemp -d)
node examples/dense-sheet/generate.mjs target > "$dense_workspace/Dense sheet.json"
node dist/stdio.mjs companion "$dense_workspace"
```

Serve `dist/site` with `python3 -m http.server 8000 --bind 127.0.0.1 --directory dist/site` in a second terminal. Open `http://127.0.0.1:8000/editor.html` in desktop Firefox, enter the companion's pairing code under **Circuits**, then open **Dense sheet**.

The target contains 32 tiles with 256 authored components and 512 wires. Each tile has a CLOCK, a toggling DFF, gates, and a seven-bit output. Select **Step clock** or **Play**. `Result1` starts at `X000100` and cycles through `X110011`, `X101010`, `X101101`, and `X000100`. The leading bit is undriven. Firefox's 50% page zoom shows more of the sheet during playback.

## Limits

| Resource | Before #20 | After #20 |
| --- | ---: | ---: |
| Authored components per sheet | 128 | 256 |
| Authored wires per sheet | 256 | 512 |
| Expanded components per circuit | 1,024 | 1,024 |
| Expanded wires per circuit | 2,048 | 2,048 |
| Expanded signal slots per circuit | 4,096 | 4,096 |
| Companion request and saved file size | 256 KiB | 256 KiB |

The flat MCP schema advertises the same authored limits. Its input maps and the saved-circuit tool's input and expected output maps support up to 256 named values per step, enough for a full sheet. The engine still validates which names and values are valid for that circuit.

## Firefox measurements

Build the Pages site and run the opt-in measurement on desktop Firefox. Close any companion using the test port before running the test. The browser, companion, and MCP client each use the current build.

```sh
npm run build:site
DENSE_SHEET_MEASURE=target node --test --test-name-pattern='Firefox measures dense-sheet playback' ui/test/firefox.test.mjs
```

To reproduce the original baseline, build `c72168b` with `examples/dense-sheet/generate.mjs`, `ui/test/firefox.test.mjs`, and `ui/test/dense-measurement.mjs` copied into the checkout. Run the same command with `DENSE_SHEET_MEASURE=baseline`. The harness first checks that the original build rejects the 256-component, 512-wire sheet in Firefox and MCP. It then generates a comparable 16-tile sheet at the original 128-component and 256-wire limits. For wire starts, the harness removes the last tile's output wire so the engine has room to accept a prospective connection. Pause and pan use the full sheets. A separate Firefox regression opens, saves, reopens, and steps the full 512-wire sheet and checks the same saved revision through MCP. It adds one component or one wire in separate fixtures to verify that both clients reject each excess independently.

The harness starts playback and waits for `Result1` to change before each of 30 wire-start samples and 30 Pause samples. For wire starts, it presses `Clock1.out` and waits for the eligible target on `Join1.bit6`. Each latency runs from the input event to the second animation frame after the expected target marker or button text appears. This uses a browser frame as a proxy for visual feedback. For pan, the harness runs six alternating 640 CSS pixel smooth horizontal scrolls during playback and records the intervals between animation frames in which the canvas scroll offset changes. Values are nearest-rank p95. The Firefox page is held at 50% zoom for every sample.

### Recorded run

Firefox 162.0 ran in a 1240 × 900 desktop window on a MacBook Air (Mac16,12) with an Apple M4, 16 GB of RAM, and macOS 27.0.1. At 50% zoom Firefox reported a 2480 × 1630 CSS pixel page viewport and a 2480 × 1554 CSS pixel canvas viewport. The original build paused simulation with `a circuit needs 1–128 components and at most 256 wires` when it opened the 256-component, 512-wire sheet. MCP `test_circuit` reported the same limit.

| Build | Authored components | Wires for wire start / Pause and pan | Components fully in view at the origin | Wire start p95 | Pause p95 | Horizontal pan frame interval p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Original `c72168b` | 128 | 255 / 256 | 96 | 133.2 ms | 31.4 ms | 16.8 ms (247 intervals) |
| Raised sheet limits | 256 | 511 / 512 | 132 | 409.0 ms | 30.6 ms | 17.0 ms (243 intervals) |

Wire-start feedback on the target sheet exceeded the 100 ms goal. The recorded target run provides a starting point for profiling that interaction. [Firefox responsiveness ticket #21](https://github.com/david-guerra/logic-sim-on-steroids/issues/21)

The saved CPU regression exercises 26 authored components and 48 wires at the root, with 244 components and 408 wires counted across linked placements. The regression steps the CPU, runs it with Play and Pause, edits the linked program, and verifies both program traces through MCP.
