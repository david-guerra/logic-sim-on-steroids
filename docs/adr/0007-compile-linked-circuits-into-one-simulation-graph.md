---
status: accepted
---

# Compile linked circuits into one simulation graph

The companion resolves subcircuits by saved circuit ID and supplies one set of definitions for an open, refresh, validation, or test operation. Rust validates the resolved hierarchy and compiles it into one simulation graph. The existing topological sort can then catch feedback through subcircuit pins, and the browser and MCP use the same signal evaluation and validation rules. [Milestone design](../superpowers/specs/2026-12-07-linked-subcircuit-adder-design.md)

## Considered options

- **Lower the hierarchy in shared TypeScript.** This would retain the flat Rust entry point, but TypeScript would take on port validation, generated component IDs, and mapping between authored pins and simulated signals.
- **Run one simulator per placement.** This would keep each circuit separate during evaluation, but it would require scheduling signals across boundaries and detecting feedback between simulators.
- **Compile the resolved hierarchy in Rust.** Reuse the compiled graph and evaluation loop. The compiler owns the mapping from authored pins to signal slots, while the companion owns saved files and revisions.

## Bus pins

Rust maps each authored bus pin to an ordered group of single-bit signal slots. Split and join expose the slots individually. Matching widths are checked before wiring the slots, so the existing topological sort can report feedback on an individual bit across linked boundaries. The hierarchy counts authored components and wires as before and caps allocation at 4,096 signal slots. The evaluator's per-slot input limit bounds the work of connecting those slots.

The browser and saved-circuit tools receive one value per authored bus pin, with the most significant bit first and `X` carried per bit. Version 3 saves carry widths and the new component types at the authored layer. Versions 1 and 2 can still serve as linked definitions. [Bus milestone design](../superpowers/specs/2026-12-08-bus-alu-milestone-design.md)
