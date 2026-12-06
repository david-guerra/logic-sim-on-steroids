import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const halfAdder = {
  components: [
    { id: "A", type: "INPUT", initial: 0 },
    { id: "B", type: "INPUT", initial: 0 },
    { id: "xor", type: "XOR" },
    { id: "and", type: "AND" },
    { id: "Sum", type: "OUTPUT" },
    { id: "Carry", type: "OUTPUT" },
  ],
  wires: [
    ["A", "out", "xor", "a"], ["B", "out", "xor", "b"],
    ["A", "out", "and", "a"], ["B", "out", "and", "b"],
    ["xor", "out", "Sum", "in"], ["and", "out", "Carry", "in"],
  ].map(([source, output, target, input]) => ({
    from: { component: source, pin: output }, to: { component: target, pin: input },
  })),
};

test("a stdio client can simulate and show a half adder", { timeout: 15_000 }, async () => {
  const entry = process.env.LOGIC_SIM_ENTRY
    ? resolve(process.env.LOGIC_SIM_ENTRY)
    : fileURLToPath(new URL("../../dist/stdio.mjs", import.meta.url));
  const client = new Client({ name: "logic-sim-test", version: "1.0.0" });
  try {
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [entry], cwd: tmpdir(),
    }));

    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ["show_circuit", "simulate"]);
    const show = tools.find((tool) => tool.name === "show_circuit");
    const uri = show._meta.ui.resourceUri;
    assert.equal(uri, "ui://logic-sim/index.html");
    assert.ok(show.inputSchema.properties.circuit.properties.wires);

    const sim = await client.callTool({
      name: "simulate",
      arguments: {
        circuit: halfAdder,
        input_sequence: [{}, { B: 1 }, { A: 1, B: 0 }, { B: 1 }, { A: "X" }],
      },
    });
    assert.ok(!sim.isError, JSON.stringify(sim));
    assert.deepEqual(sim.structuredContent.trace, [
      { step: 0, outputs: { Sum: 0, Carry: 0 } },
      { step: 1, outputs: { Sum: 1, Carry: 0 } },
      { step: 2, outputs: { Sum: 1, Carry: 0 } },
      { step: 3, outputs: { Sum: 0, Carry: 1 } },
      { step: 4, outputs: { Sum: "X", Carry: "X" } },
    ]);
    assert.deepEqual(JSON.parse(sim.content[0].text), sim.structuredContent);

    const shown = await client.callTool({
      name: "show_circuit", arguments: { circuit: halfAdder },
    });
    assert.ok(!shown.isError, JSON.stringify(shown));
    assert.deepEqual(shown.structuredContent.circuit, halfAdder);
    assert.deepEqual(shown.structuredContent.initial.outputs, { Sum: 0, Carry: 0 });
    assert.match(shown.content[0].text, /Carry = 0.*Sum = 0/s);

    const invalid = await client.callTool({
      name: "show_circuit",
      arguments: { circuit: { ...halfAdder, wires: [...halfAdder.wires, halfAdder.wires[0]] } },
    });
    assert.equal(invalid.isError, true);
    assert.match(invalid.content[0].text, /multiple drivers for xor\.a/);

    const invalidInput = await client.callTool({
      name: "simulate",
      arguments: { circuit: halfAdder, input_sequence: [{}, { Sum: 1 }] },
    });
    assert.equal(invalidInput.isError, true);
    assert.match(invalidInput.content[0].text, /input_sequence\[1\].*not an INPUT/);

    const invalidShape = await client.callTool({
      name: "show_circuit", arguments: { circuit: { components: [], wires: [] } },
    });
    assert.equal(invalidShape.isError, true);
    assert.match(invalidShape.content[0].text, /components/);

    const { contents: [view] } = await client.readResource({ uri });
    assert.equal(view.mimeType, "text/html;profile=mcp-app");
    assert.match(view.text, /<svg[\s>]/);
    assert.match(view.text, /data:application\/wasm;base64,AGFzbQ/);
    assert.doesNotMatch(view.text, /<script[^>]+src=/);
    // The viewer stays dependency-free. These markers appear in every React and React DOM build.
    assert.doesNotMatch(view.text, /__reactFiber|react\.(transitional\.)?element/);
  } finally {
    await client.close();
  }
});
