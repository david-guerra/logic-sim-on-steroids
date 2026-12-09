# Milestone 5 — Run a 4-bit CPU

Ship a 4-bit accumulator CPU that a user can open in the browser, step through a short program, and run with Play/Pause. Verify its intermediate and final states through MCP using the same saved circuit. Use the CPU and a dense sheet to establish where the editor and engine need to scale.

## The saved CPU

Ship the CPU, its program circuit, and all its linked dependencies together as ordinary saved circuits in a circuit workspace. A user can open the program circuit, inspect and edit its wiring, and save it through the editor. The CPU resolves it by saved circuit ID just as it resolves the Milestone 4 ALU.

- Use a 4-bit accumulator, a 2-bit program counter, and a latched halt flag. The CPU's top-level CLOCK drives the flip-flops. Reset starts the clock low, the accumulator and program counter at zero, and the halt flag clear.
- The program circuit takes the program counter as an address and uses gates and fixed signals to supply an opcode and a 4-bit immediate operand. Each rising clock edge executes the addressed instruction. `LOAD` takes the operand directly. `ADD` and `AND` use the linked ALU. `ADD` wraps modulo 16. The program counter advances after each of those three instructions.
- `HALT` sets the halt flag and holds the accumulator and program counter. Further clock edges preserve that state until reset. Expose `Accumulator`, `PC`, and `Halted` as named outputs so a user can inspect the same state in the browser and in an MCP trace.

The shipped program is `LOAD 14 → ADD 5 → AND 6 → HALT`. Values in the table are shown in decimal. The editor and MCP use the existing binary bus representation.

| Clock step since reset | Event | Accumulator | PC | Halted |
| --- | --- | ---: | ---: | ---: |
| 0 | Reset state | 0 | 0 | 0 |
| 1 | Load 14 | 14 | 1 | 0 |
| 3 | Add 5 | 3 | 2 | 0 |
| 5 | AND with 6 | 2 | 3 | 0 |
| 7 | Halt | 2 | 3 | 1 |
| 9 | Further rising edge | 2 | 3 | 1 |

Even clock steps are falling edges and hold all three outputs. In `test_circuit`, the trace index for a clock step is one less than the clock step number in the table.

Change the second instruction to `ADD 6` by editing and saving the linked program circuit. After reopening the CPU or refreshing its subcircuits and resetting, the accumulator goes through `14 → 4 → 4` and holds at `4` after halt. The CPU's saved revision stays the same. The MCP trace records the new program revision.

## Clock playback

- Put Play/Pause next to Step clock in the standalone editor. Offer Play on any circuit where Step clock is available. Play repeats the same clock step at a fixed, readable pace. Start with one step about every 500 ms, giving the demo CPU one rising edge per second.
- Pause preserves the current simulation state. A clock step already running may finish. Start no new automatic clock steps after pausing, and wait for each automatic step to finish before starting another. Step clock is available again when paused. Resume continues from the preserved state.
- Keep live inputs and layout editable during playback. Stop playback when applying a netlist edit, opening another circuit, resetting the simulation, or refreshing linked definitions in a way that replaces or invalidates the simulation. Keep the existing rules for which of those actions preserve or reset simulation state. If simulation reports an error, stop playback and show the error.
- The CPU exposes `Halted` while the editor clock continues to step. The user can pause at any time, including after the CPU halts. Keep both controls keyboard-accessible and provide a visible indication of whether playback is active.

## CPU-scale acceptance

- Use the saved CPU to exercise hierarchy expansion, manual stepping, playback, and the MCP trace. Also use a reproducible, valid dense sheet of roughly 256 authored components and 512 wires to measure pan, zoom, and wire-target feedback. Exercise the dense sheet with changing signals during playback and enough of the sheet in view to test rendering.
- Establish and record a baseline on desktop Firefox. Record the browser version, hardware, viewport, circuit sizes, and measurement procedure. If the dense sheet exceeds a current limit, record that rejection and measure the largest comparable sheet the baseline accepts. Use the target dense sheet after raising the relevant limits.
- Under the recorded setup, target a 95th-percentile latency of at most 100 ms from starting a wire to seeing eligible targets, at most 100 ms from activating Pause to seeing the control respond, and at most 33 ms between rendered frames during continuous pan and zoom. Measure repeated interactions while the clock is playing. Verify separately that decisions to pause take effect at the clock-step boundary and that clock steps cannot queue up.
- Profile the interaction that misses its target before changing the implementation. Raise the limits required by the accepted circuits and keep explicit bounds on resource use. If measurements identify SVG rendering as the bottleneck, use the existing renderer boundary to improve or replace it. Preserve keyboard access and observable test behavior if the renderer changes. [Renderer decision](../../adr/0005-draw-circuits-through-a-replaceable-renderer.md)

## Approaches considered

- **A CPU built from existing circuit primitives and a linked, wired program.** This is the chosen approach. The demo exercises the circuit authoring and simulation features a user already has. Editing one operand proves that the CPU executes the linked program and picks up its saved revisions. This keeps the program small enough to inspect as wiring.
- **A ROM component with a program editor.** A ROM would make larger programs easier to enter and change. It would also require a new component, validation, saved representation, and browser authoring controls before the first CPU could run. The milestone uses the wired program for its four instructions.
- **Scale the engine and renderer before building the CPU.** A benchmark-first effort could raise a minimum supported size early. Building the CPU and measuring a dense sheet gives us both a real workload and an independent stress case, so changes can address the observed bottlenecks.

Opcode encoding, gate layout, exact resource ceilings, and which measured bottlenecks need code changes are implementation decisions. This milestone's program is four words long. A program loader, writable memory, and an assembler can be designed when a future circuit needs them.

## Acceptance walkthrough

1. Open the shipped saved circuit workspace in Firefox and load the CPU. Reset it and verify the initial outputs. Step the clock nine times and check the table, including falling-edge holds and the rising edge after halt. Verify the same trace through the saved-circuit MCP tool.
2. Reset and start Play. Pause before the CPU halts, inspect its outputs, and advance a manual step. Resume and let the CPU halt. Confirm the result stays at `0010` across further clock steps. Reset during playback and verify that the clock stays low and the initial outputs remain visible.
3. Use a circuit with a live input to verify that input changes and layout moves preserve playback. Apply a netlist change and open another circuit while playing in separate runs. Verify that each stops playback. Exercise Pause with a step in flight and confirm playback leaves no queued automatic step.
4. Change `ADD 5` to `ADD 6` in the program circuit through the browser editor and save it. Refresh or reopen the CPU and verify the new result, `0100`, through the editor and MCP. Check that the trace identifies the new program revision and the same CPU revision.
5. Run the dense-sheet measurements, record the results against the three targets, and run the existing flat, sequential, linked-circuit, and bus workflows as regressions.
