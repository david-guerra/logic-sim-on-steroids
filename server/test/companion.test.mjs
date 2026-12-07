import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rename, rm } from "node:fs/promises";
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
