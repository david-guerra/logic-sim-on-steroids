# Contributing

## Set up the project

Install Node.js 22, matching GitHub Actions, and stable Rust through rustup. From the repository root, run the following commands.

```sh
rustup target add wasm32-unknown-unknown
npm ci
```

To try the editor, run `npm run build:site` and open `dist/site/index.html`. The [README](README.md#browser-editor) walks through building a half adder and connecting the local companion.

## Run the tests

| Command | What it covers |
| --- | --- |
| `cargo test --locked` | Rust engine and netlist validation |
| `npm run test:unit` | Editor model using the Rust engine compiled to WebAssembly |
| `npm test` | Build and typechecking, editor unit tests, companion API, and stdio MCP |
| `npm run test:firefox` | Standalone editor, shared circuits, and the bundled MCP viewer in Firefox |

Install desktop Firefox for the browser suite. Use `MOZ_HEADLESS=1 npm run test:firefox` to run it headless, as CI does. If Selenium cannot find Firefox, set `FIREFOX_BINARY` to the path to its executable.

The integration and Firefox suites start their own companion on port 43167. Stop any companion already running on that port before starting either suite.

## Start with an issue

1. Search [GitHub Issues](https://github.com/david-guerra/logic-sim-on-steroids/issues) for the bug or change. If it has no issue, open one with the relevant template and describe the behavior you want.
2. Use the issue to agree on scope and acceptance criteria before implementation. The [triage labels](docs/agents/triage-labels.md) show whether an issue is ready, needs evaluation or more information, or will be left unresolved.
3. Open a pull request against `main`. Link the issue, summarize the change, and list the tests you ran and their results.

## Record design decisions

Read the [product scope](docs/product-scope.md) before proposing a change to product behavior. Use the circuit vocabulary in [GLOSSARY.md](GLOSSARY.md). When the project agrees on a new term or changes an existing definition, update that glossary.

When a decision changes an architectural contract or affects how the engine, editor, or MCP server fit together, record it in [docs/adr/](docs/adr/). Describe the context, the decision, and its consequences. Use the [domain documentation](docs/agents/domain.md) for the project's glossary and ADR conventions.

The [Code of Conduct](CODE_OF_CONDUCT.md) applies to contributions and discussions. Follow the [security policy](SECURITY.md) for private vulnerability reports.
