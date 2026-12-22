# Build the editor interface with React

The standalone browser editor moves from hand-written DOM code to React with TypeScript, Tailwind CSS v4, and shadcn/ui. The roadmap adds panels and dialogs for saving, connecting to the companion, recovering drafts, and working with subcircuits, and the hand-written editor already coordinated several interactions in one large module. React gives each part of the interface its own component. shadcn/ui supplies accessible menus, popovers, and dialogs whose source the project owns and restyles. The design tokens stay CSS custom properties, so the Tailwind theme and the circuit renderer read the same colors in light and dark themes.

The bundled MCP viewer uses no React or other UI framework, only the MCP Apps package that connects it to its host. It is a small self-contained page in a sandboxed iframe, and React would add weight without simplifying it.

## Considered options

- **React Flow.** It provides pan, zoom, selection, and connection checks for node editors, but it draws each node as an HTML element and suits hundreds to a few thousand nodes. The editor aims at CPU-scale circuits with gate symbols, buses, and signal styling that changes every step, which would work against both its rendering model and its look.
- **Svelte or Solid.** Both are smaller and faster at fine-grained updates, with thinner component ecosystems. Rendering speed matters less once the canvas has its own renderer. See [the renderer decision](0005-draw-circuits-through-a-replaceable-renderer.md).
- **Plain CSS or CSS Modules.** Scoped plain CSS remains workable. Tailwind with shadcn/ui gives the editor one set of styled, accessible primitives built on the same tokens.
