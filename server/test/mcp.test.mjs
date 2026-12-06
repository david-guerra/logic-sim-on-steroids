import assert from "node:assert/strict";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { startCompanion } from "./companion-process.mjs";

const bundledEntry = fileURLToPath(new URL("../../dist/stdio.mjs", import.meta.url));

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
    : bundledEntry;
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

test("stdio lists, inspects, and tests a saved circuit after its file is renamed", { timeout: 15_000 }, async (t) => {
  const workspace = await mkdtemp(join(tmpdir(), "logic-sim-mcp-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const code = await startCompanion(t, workspace);
  const positions = Object.fromEntries(halfAdder.components.map(({ id }, index) => [id, { x: index * 100, y: 80 }]));
  const saved = await fetch("http://127.0.0.1:43167/circuits", {
    method: "POST",
    headers: { authorization: `Bearer ${code}`, "content-type": "application/json" },
    body: JSON.stringify({ name: "half-adder", netlist: halfAdder, positions }),
  });
  assert.equal(saved.status, 201);
  const { circuit } = await saved.json();
  const { id, revision } = circuit;

  const client = new Client({ name: "logic-sim-workspace-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [bundledEntry], cwd: tmpdir(),
    env: { LOGIC_SIM_PAIRING_CODE: code },
  }));

  const listed = await client.callTool({ name: "list_circuits", arguments: {} });
  assert.ok(!listed.isError, JSON.stringify(listed));
  assert.deepEqual(listed.structuredContent, { circuits: [{ id, revision, name: "half-adder" }] });

  await rename(join(workspace, "half-adder.json"), join(workspace, "renamed.json"));
  const inspect = () => client.callTool({ name: "inspect_circuit", arguments: { id } });
  const inspected = await inspect();
  assert.ok(!inspected.isError, JSON.stringify(inspected));
  assert.deepEqual(inspected.structuredContent, { name: "renamed", circuit });

  const input_sequence = [{}, { B: 1 }, { A: 1, B: 0 }, { B: 1 }];
  const expected_outputs = [{ Sum: 0, Carry: 0 }, { Sum: 1, Carry: 0 }, { Sum: 1, Carry: 0 }, { Sum: 0, Carry: 1 }];
  const testCircuit = (expectations) => client.callTool({
    name: "test_circuit", arguments: { id, input_sequence, expected_outputs: expectations },
  });
  const passed = await testCircuit(expected_outputs);
  assert.ok(!passed.isError, JSON.stringify(passed));
  assert.deepEqual(passed.structuredContent, {
    id, revision, passed: true, failed_steps: [],
    trace: expected_outputs.map((expected, step) => ({ step, actual: expected, expected, passed: true })),
  });

  const wrong = { Carry: 1 };
  const failed = await testCircuit([expected_outputs[0], wrong, ...expected_outputs.slice(2)]);
  assert.ok(!failed.isError, JSON.stringify(failed));
  assert.deepEqual(failed.structuredContent, {
    id, revision, passed: false, failed_steps: [1],
    trace: passed.structuredContent.trace.with(1, { step: 1, actual: { Sum: 1, Carry: 0 }, expected: wrong, passed: false }),
  });
  assert.deepEqual(JSON.parse(failed.content[0].text), failed.structuredContent);

  const short = await testCircuit(expected_outputs.slice(0, 3));
  assert.equal(short.isError, true);
  assert.match(short.content[0].text, /one.*per input step/i);
  const unknownOutput = await testCircuit([{ A: 0 }, ...expected_outputs.slice(1)]);
  assert.equal(unknownOutput.isError, true);
  assert.match(unknownOutput.content[0].text, /expected_outputs\[0\].*A.*not an OUTPUT/);
  assert.deepEqual((await inspect()).structuredContent, inspected.structuredContent);
});
