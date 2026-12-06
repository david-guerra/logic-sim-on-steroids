# Route shared saves through a local companion

The browser editor is a static GitHub Pages app and can draw and simulate circuits with Rust/WASM before connecting to anything local. For shared files, the user connects the page to a companion process bundled with the local install. The companion runs on the user's computer, exposes a loopback connection, and owns writes to the shared JSON files. The stdio MCP server sends its saved-circuit operations through the same companion.

The shared write path coordinates browser and MCP saves even when multiple MCP clients are running. Serving a connected editor from the companion would avoid the hosted page's browser permission prompt, but would move the shared editing workflow off GitHub Pages. The v1 `simulate` and `show_circuit` tools and the inline viewer continue to work independently of the companion.

The user chooses one local folder as the circuit workspace when starting the companion. Both clients list and open saved circuits by circuit ID through the companion. Renaming a file within the workspace preserves its circuit ID.

For the first milestone, npm/npx provides the companion launch and setup path. The Claude Desktop `.mcpb` package continues to deliver the v1 simulator and inline viewer. Companion setup from that package follows in a later milestone.
