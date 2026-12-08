import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startCompanion } from "./companion-process.mjs";

const url = "http://127.0.0.1:43167";

const halfAdder = {
  components: [
    { id: "A", type: "INPUT", initial: 0 }, { id: "B", type: "INPUT", initial: 0 },
    { id: "xor", type: "XOR" }, { id: "and", type: "AND" },
    { id: "Sum", type: "OUTPUT" }, { id: "Carry", type: "OUTPUT" },
  ],
  wires: [
    ["A", "xor", "a"], ["B", "xor", "b"], ["A", "and", "a"],
    ["B", "and", "b"], ["xor", "Sum", "in"], ["and", "Carry", "in"],
  ].map(([from, to, pin]) => ({ from: { component: from, pin: "out" }, to: { component: to, pin } })),
};
const positions = {
  A: { x: 40, y: 120 }, B: { x: 40, y: 240 }, xor: { x: 310, y: 135 },
  and: { x: 320, y: 275 }, Sum: { x: 570, y: 120 }, Carry: { x: 570, y: 270 },
};

async function openWorkspace(t) {
  const workspace = await mkdtemp(join(tmpdir(), "logic-sim-circuits-"));
  t.after(() => rm(workspace, { recursive: true, force: true }));
  const code = await startCompanion(t, workspace);
  const request = (path, method = "GET", data, origin = "https://david-guerra.github.io") => fetch(url + path, {
    method,
    headers: {
      origin,
      authorization: `Bearer ${code}`,
      ...(data && { "content-type": "application/json" }),
    },
    body: data && JSON.stringify(data),
  });
  return { workspace, request };
}

test("the companion saves and finds a half adder by ID after a file rename", { timeout: 15_000 }, async (t) => {
  const { workspace, request } = await openWorkspace(t);
  assert.equal((await fetch(`${url}/circuits`)).status, 401);
  assert.equal((await request("/circuits", "GET", undefined, "https://example.com")).status, 403);
  const created = await request("/circuits", "POST", { name: "half-adder", netlist: halfAdder, positions });
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("access-control-allow-origin"), "https://david-guerra.github.io");
  const { circuit } = await created.json();
  assert.deepEqual(await readdir(workspace), ["half-adder.json"]);
  const file = JSON.parse(await readFile(join(workspace, "half-adder.json"), "utf8"));
  assert.deepEqual(file, { version: 1, id: circuit.id, revision: circuit.revision, netlist: halfAdder, positions });
  await rename(join(workspace, "half-adder.json"), join(workspace, "renamed"));
  assert.deepEqual(await (await request("/circuits")).json(), [
    { name: "renamed", id: circuit.id, revision: circuit.revision },
  ]);
  const path = `/circuits/${circuit.id}`;
  assert.deepEqual(await (await request(path)).json(), { name: "renamed", circuit });
});

test("overlapping saves from one revision commit exactly one valid change", { timeout: 15_000 }, async (t) => {
  const { workspace, request } = await openWorkspace(t);
  const created = await request("/circuits", "POST", { name: "half-adder", netlist: halfAdder, positions });
  assert.equal(created.status, 201);
  const { circuit } = await created.json();
  await rename(join(workspace, "half-adder.json"), join(workspace, "renamed.json"));
  const path = `/circuits/${circuit.id}`;
  const base = { baseRevision: circuit.revision, netlist: halfAdder, positions };
  const invalid = await request(path, "PUT", { ...base, netlist: { ...halfAdder, wires: [
    ...halfAdder.wires, halfAdder.wires[0],
  ] } });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /multiple drivers for xor\.a/);
  const moveXor = { ...base, positions: { ...positions, xor: { x: 350, y: 170 } } };
  const rewireCarry = { ...base, netlist: { ...halfAdder, wires: halfAdder.wires.map((wire) =>
    wire.to.component === "Carry" ? { ...wire, from: { component: "xor", pin: "out" } } : wire) } };
  const candidates = [moveXor, rewireCarry];
  const replies = await Promise.all(candidates.map((candidate) => request(path, "PUT", candidate)));
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409]);
  const winnerIndex = replies.findIndex(({ status }) => status === 200);
  const winner = await replies[winnerIndex].json();
  const conflict = await replies[1 - winnerIndex].json();
  assert.equal(winner.circuit.id, circuit.id);
  assert.notEqual(winner.circuit.revision, circuit.revision);
  assert.equal(conflict.currentRevision, winner.circuit.revision);
  assert.deepEqual(winner.circuit.positions, candidates[winnerIndex].positions);
  assert.deepEqual(winner.circuit.netlist, candidates[winnerIndex].netlist);
  assert.equal((await request(path, "PUT", base)).status, 409);
  assert.deepEqual(await (await request(path)).json(), winner);
  assert.deepEqual(await readdir(workspace), ["renamed.json"]);
});

test("the companion saves linked circuits and resolves one saved definition per ID", { timeout: 15_000 }, async (t) => {
  const { workspace, request } = await openWorkspace(t);
  const childReply = await request("/circuits", "POST", { name: "half-adder", netlist: halfAdder, positions });
  assert.equal(childReply.status, 201);
  const { circuit: child } = await childReply.json();
  const linked = {
    netlist: {
      components: [
        { id: "h0", type: "SUBCIRCUIT", circuitId: child.id },
        { id: "h1", type: "SUBCIRCUIT", circuitId: child.id },
        { id: "result", type: "OUTPUT" },
      ],
      wires: [{ from: { component: "h0", pin: "Sum" }, to: { component: "result", pin: "in" } }],
    },
    positions: { h0: { x: 25, y: 30 }, h1: { x: 50, y: 60 }, result: { x: 200, y: 30 } },
  };
  const parentReply = await request("/circuits", "POST", { name: "parent", ...linked });
  assert.equal(parentReply.status, 201, await parentReply.clone().text());
  const { circuit: parent } = await parentReply.json();
  assert.deepEqual(JSON.parse(await readFile(join(workspace, "parent.json"), "utf8")), {
    version: 2, id: parent.id, revision: parent.revision, ...linked,
  });

  await rename(join(workspace, "half-adder.json"), join(workspace, "renamed.json"));
  const parentPath = `/circuits/${parent.id}`;
  assert.deepEqual(await (await request(`${parentPath}/resolved`)).json(), {
    name: "parent", circuit: parent,
    definitions: { [child.id]: { name: "renamed", revision: child.revision, netlist: halfAdder } },
  });
  const base = { ...linked, baseRevision: parent.revision };
  const updated = await request(parentPath, "PUT", { ...base, positions: { ...linked.positions, h0: { x: 45, y: 30 } } });
  assert.equal(updated.status, 200);
  const saved = await updated.json();
  assert.equal(saved.circuit.version, 2);
  const stale = await request(parentPath, "PUT", base);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).currentRevision, saved.circuit.revision);
  assert.deepEqual(await (await request(parentPath)).json(), saved);

  const invalidChild = { ...halfAdder, wires: [
    { from: { component: "A", pin: "unknown" }, to: { component: "xor", pin: "a" } },
  ] };
  await writeFile(join(workspace, "renamed.json"), JSON.stringify({ ...child, netlist: invalidChild }));
  const definitions = { [child.id]: { name: "renamed", revision: child.revision, netlist: invalidChild } };
  const refresh = await request("/subcircuits/resolve", "POST", { circuitIds: [child.id, child.id], rootId: parent.id });
  assert.equal(refresh.status, 200);
  assert.deepEqual(await refresh.json(), definitions, "the compiler can diagnose an invalid but readable definition");
  assert.deepEqual((await (await request(`${parentPath}/resolved`)).json()).definitions, definitions);
  assert.equal((await request(`/circuits/${child.id}`)).status, 404);
  assert.ok(!(await (await request("/subcircuits")).json()).some(({ id }) => id === child.id));
});

test("a child cannot invalidate a saved direct dependent", { timeout: 15_000 }, async (t) => {
  const { workspace, request } = await openWorkspace(t);
  async function create(name, components, wires) {
    const netlist = { components, wires };
    const positions = Object.fromEntries(components.map(({ id }, index) => [id, { x: index * 75, y: 120 }]));
    const reply = await request("/circuits", "POST", { name, netlist, positions });
    assert.equal(reply.status, 201, await reply.clone().text());
    return (await reply.json()).circuit;
  }
  const wire = (from, out, to, input) => ({
    from: { component: from, pin: out }, to: { component: to, pin: input },
  });
  const child = await create("child", [
    { id: "source", type: "INPUT", initial: 0 }, { id: "feedback", type: "INPUT" }, { id: "result", type: "OUTPUT" },
  ], [wire("source", "out", "result", "in")]);
  const unrelated = await create("unrelated", [{ id: "pin", type: "INPUT" }], []);
  const parent = await create("feedback-parent", [
    { id: "unrelated", type: "SUBCIRCUIT", circuitId: unrelated.id },
    { id: "placement", type: "SUBCIRCUIT", circuitId: child.id }, { id: "inverter", type: "NOT" },
  ], [wire("placement", "result", "inverter", "in"), wire("inverter", "out", "placement", "feedback")]);
  const childPath = `/circuits/${child.id}`;
  const base = { baseRevision: child.revision, netlist: child.netlist, positions: child.positions };
  const disconnect = {
    netlist: { components: child.netlist.components.with(2, { id: "renamed", type: "OUTPUT" }),
      wires: [wire("source", "out", "renamed", "in")] },
    positions: { source: child.positions.source, feedback: child.positions.feedback, renamed: child.positions.result },
  };
  const disconnected = await request(childPath, "PUT", { ...base, ...disconnect });
  assert.equal(disconnected.status, 400);
  assert.match((await disconnected.json()).error, /feedback-parent.*wire 0.*placement\.result/);
  const feedback = await request(childPath, "PUT", { ...base,
    netlist: { ...child.netlist, wires: [wire("feedback", "out", "result", "in")] },
  });
  assert.equal(feedback.status, 400);
  assert.match((await feedback.json()).error, /feedback-parent.*combinational (cycle|loop)/i);
  assert.deepEqual((await (await request(childPath)).json()).circuit, child);
  assert.deepEqual((await (await request(`/circuits/${parent.id}`)).json()).circuit, parent);

  await rm(join(workspace, "unrelated.json"));
  const masked = await request(childPath, "PUT", { ...base, ...disconnect });
  assert.equal(masked.status, 400);
  assert.match((await masked.json()).error, /feedback-parent.*wire 0.*placement\.result/);
  const maskedFeedback = await request(childPath, "PUT", { ...base,
    netlist: { ...child.netlist, wires: [wire("feedback", "out", "result", "in")] },
  });
  assert.equal(maskedFeedback.status, 400);
  assert.match((await maskedFeedback.json()).error, /feedback-parent.*combinational (cycle|loop)/i);
  const moved = await request(childPath, "PUT", { ...base, positions: { ...child.positions, source: { x: 8, y: 12 } } });
  assert.equal(moved.status, 200);
  const { circuit: updated } = await moved.json();
  const stale = await request(childPath, "PUT", base);
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).currentRevision, updated.revision);
});
