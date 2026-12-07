---
status: proposed
---

# Compile linked circuits into one simulation graph

The companion resolves subcircuits by saved circuit ID and supplies one set of definitions for an open, refresh, validation, or test operation. Rust validates the resolved hierarchy and compiles it into one simulation graph. The existing topological sort can then catch feedback through subcircuit pins, and the browser and MCP use the same signal evaluation and validation rules. [Milestone design](../superpowers/specs/2026-12-07-linked-subcircuit-adder-design.md)

## Considered options

- **Lower the hierarchy in shared TypeScript.** This would retain the flat Rust entry point, but TypeScript would take on port validation, generated component IDs, and mapping between authored pins and simulated signals.
- **Run one simulator per placement.** This would keep each circuit separate during evaluation, but it would require scheduling signals across boundaries and detecting feedback between simulators.
- **Compile the resolved hierarchy in Rust.** Reuse the compiled graph and evaluation loop. The compiler owns the mapping from authored pins to signal slots, while the companion owns saved files and revisions.
