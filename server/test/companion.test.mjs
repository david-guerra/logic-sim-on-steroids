import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { launchCompanion, startCompanion } from "./companion-process.mjs";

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
  const { workspaceId } = await (await fetch(`${url}/workspace`, { headers: { authorization: `Bearer ${code}` } })).json();
  const request = (path, method = "GET", data, origin = "https://david-guerra.github.io") => fetch(url + path, {
    method,
    headers: {
      origin,
      authorization: `Bearer ${code}`,
      ...(data && { "content-type": "application/json", "x-logic-sim-workspace": workspaceId }),
    },
    body: data && JSON.stringify(data),
  });
  return { workspace, request };
}

test("workspace identity survives restart and rejects a browser save to a copied workspace", { timeout: 15_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "logic-sim-workspace-identity-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const workspace = join(directory, "original");
  const copy = join(directory, "copy");
  await mkdir(workspace);
  let companion = await launchCompanion(t, workspace);
  const request = (path, method = "GET", data, workspaceId) => fetch(url + path, {
    method,
    headers: {
      origin: "https://david-guerra.github.io",
      authorization: `Bearer ${companion.code}`,
      ...(data && { "content-type": "application/json" }),
      ...(workspaceId && { "x-logic-sim-workspace": workspaceId }),
    },
    body: data && JSON.stringify(data),
  });
  const identify = async () => {
    const response = await request("/workspace");
    assert.equal(response.status, 200);
    const { workspaceId } = await response.json();
    assert.equal(typeof workspaceId, "string");
    assert.ok(workspaceId && !workspaceId.includes(workspace));
    return workspaceId;
  };
  assert.equal((await fetch(`${url}/workspace`)).status, 401);
  const originalId = await identify();
  const created = await request("/circuits", "POST", { name: "half-adder", netlist: halfAdder, positions }, originalId);
  assert.equal(created.status, 201);
  const original = await created.json();
  const path = `/circuits/${original.circuit.id}`;
  const draft = { netlist: halfAdder, positions, baseRevision: original.circuit.revision };

  await companion.stop();
  await cp(workspace, copy, { recursive: true });
  companion = await launchCompanion(t, workspace);
  assert.equal(await identify(), originalId);
  await companion.stop();
  companion = await launchCompanion(t, copy);
  const copyId = await identify();
  assert.notEqual(copyId, originalId);
  assert.deepEqual(await (await request(path)).json(), original);
  const rejected = await request(path, "PUT", draft, originalId);
  assert.equal(rejected.status, 409);
  assert.match((await rejected.json()).error, /different circuit workspace/);
  assert.equal((await request(path, "PUT", draft)).status, 400);
  assert.deepEqual(await (await request(path)).json(), original);
  assert.equal((await request(path, "PUT", draft, copyId)).status, 200);

  // Replacing the directory on disk must not let a running companion write under its old identity.
  const moved = join(directory, "moved");
  await rename(copy, moved);
  await cp(workspace, copy, { recursive: true });
  const replacementSave = await request(path, "PUT", draft, copyId);
  assert.equal(replacementSave.status, 409);
  assert.match((await replacementSave.json()).error, /restart the companion/i);
  assert.equal((await request("/workspace")).status, 409);
  assert.deepEqual(JSON.parse(await readFile(join(copy, "half-adder.json"), "utf8")), original.circuit);
  await companion.stop();
  companion = await launchCompanion(t, moved);
  assert.equal(await identify(), copyId);
});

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
  const grandparent = await request("/circuits", "POST", {
    name: "grandparent",
    netlist: { components: [{ id: "p", type: "SUBCIRCUIT", circuitId: parent.id }], wires: [] },
    positions: { p: { x: 25, y: 60 } },
  });
  assert.equal(grandparent.status, 201);
  const { circuit: outer } = await grandparent.json();
  assert.equal((await (await request("/workspace")).json()).placementCounts, true);
  assert.deepEqual(await (await request(`${parentPath}/resolved`)).json(), {
    name: "parent", circuit: parent,
    definitions: { [child.id]: { name: "renamed", revision: child.revision, netlist: halfAdder } },
    placements: [{ parentId: outer.id, parentName: "grandparent", count: 1 }],
  });
  assert.deepEqual((await (await request(`/circuits/${child.id}/resolved`)).json()).placements, [
    { parentId: parent.id, parentName: "parent", count: 2 },
  ]);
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

const placement = (id, circuitId) => ({ id, type: "SUBCIRCUIT", circuitId });
const wire = (source, output, target, input) => ({
  from: { component: source, pin: output }, to: { component: target, pin: input },
});

function circuitContents(components, wires = []) {
  return {
    netlist: { components, wires },
    positions: Object.fromEntries(components.map(({ id }, index) => [id, { x: index * 75, y: 120 }])),
  };
}

async function saveCircuit(request, name, components, wires) {
  const response = await request("/circuits", "POST", { name, ...circuitContents(components, wires) });
  assert.equal(response.status, 201, await response.clone().text());
  return (await response.json()).circuit;
}

test("a leaf edit cannot introduce feedback in an indirect saved dependent", { timeout: 15_000 }, async (t) => {
  const { workspace, request } = await openWorkspace(t);
  const child = await saveCircuit(request, "child", [
    { id: "source", type: "INPUT", initial: 0 }, { id: "feedback", type: "INPUT" }, { id: "result", type: "OUTPUT" },
  ], [wire("source", "out", "result", "in")]);
  const parent = await saveCircuit(request, "parent", [
    { id: "in", type: "INPUT" }, placement("child", child.id), { id: "out", type: "OUTPUT" },
  ], [wire("in", "out", "child", "feedback"), wire("child", "result", "out", "in")]);
  const unrelated = await saveCircuit(request, "unrelated", [{ id: "pin", type: "INPUT" }]);
  const unrelatedWrapper = await saveCircuit(request, "unrelated-wrapper", [placement("unrelated", unrelated.id)]);
  const grandparent = await saveCircuit(request, "grandparent", [
    placement("unrelated", unrelatedWrapper.id), placement("parent", parent.id), { id: "inverter", type: "NOT" },
  ], [wire("parent", "out", "inverter", "in"), wire("inverter", "out", "parent", "in")]);

  const childPath = `/circuits/${child.id}`;
  const base = { baseRevision: child.revision, positions: child.positions };
  const feedback = { ...base, netlist: { ...child.netlist, wires: [wire("feedback", "out", "result", "in")] } };
  async function expectFeedbackRejected() {
    const response = await request(childPath, "PUT", feedback);
    assert.equal(response.status, 400, await response.clone().text());
    assert.match((await response.json()).error, /Saved circuit grandparent:.*combinational cycle.*parent\//);
  }
  await expectFeedbackRejected();

  const unrelatedPath = join(workspace, "unrelated.json");
  await writeFile(unrelatedPath, JSON.stringify({ ...unrelated, netlist: {
    ...unrelated.netlist, wires: [wire("pin", "bad-pin", "pin", "in")],
  } }));
  await expectFeedbackRejected();
  await rm(unrelatedPath);
  await expectFeedbackRejected();
  await writeFile(unrelatedPath, JSON.stringify(unrelated));

  const wrapperPath = join(workspace, "unrelated-wrapper.json");
  await writeFile(wrapperPath, JSON.stringify({ ...unrelatedWrapper,
    ...circuitContents([...unrelatedWrapper.netlist.components, { id: "inverter", type: "NOT" }],
      [wire("inverter", "bad-pin", "inverter", "in")]),
  }));
  await expectFeedbackRejected();
  await writeFile(wrapperPath, JSON.stringify(unrelatedWrapper));

  const grandparentPath = join(workspace, "grandparent.json");
  await writeFile(grandparentPath, JSON.stringify({ ...grandparent,
    ...circuitContents([{ id: "oldCycle", type: "NOT" }, ...grandparent.netlist.components],
      [wire("oldCycle", "out", "oldCycle", "in"), ...grandparent.netlist.wires]),
  }));
  await expectFeedbackRejected();

  await writeFile(grandparentPath, JSON.stringify(grandparent));
  for (const circuit of [child, parent, grandparent]) {
    assert.deepEqual((await (await request(`/circuits/${circuit.id}`)).json()).circuit, circuit);
  }

  await rm(unrelatedPath);
  const validEdit = { ...base, netlist: { ...child.netlist, wires: [] } };
  const accepted = await request(childPath, "PUT", validEdit);
  assert.equal(accepted.status, 200, await accepted.clone().text());
  assert.notEqual((await accepted.json()).circuit.revision, child.revision);
});

test("repairing a linked pin is allowed when another saved wire is already invalid", { timeout: 15_000 }, async (t) => {
  const { workspace, request } = await openWorkspace(t);
  const child = await saveCircuit(request, "child", [{ id: "a", type: "INPUT" }]);
  const parent = await saveCircuit(request, "parent", [
    { id: "source", type: "INPUT" }, placement("child", child.id), { id: "inverter", type: "NOT" },
  ]);
  await writeFile(join(workspace, "parent.json"), JSON.stringify({ ...parent, netlist: {
    ...parent.netlist, wires: [wire("source", "out", "child", "b"), wire("child", "result", "inverter", "bad-pin")],
  } }));
  const repair = await request(`/circuits/${child.id}`, "PUT", {
    baseRevision: child.revision, ...circuitContents([
      ...child.netlist.components, { id: "b", type: "INPUT" }, { id: "result", type: "OUTPUT" },
    ]),
  });
  assert.equal(repair.status, 200, await repair.clone().text());
});

test("placement choices exclude indirect recursion and nested stateful circuits", { timeout: 15_000 }, async (t) => {
  const { workspace, request } = await openWorkspace(t);
  const leaf = await saveCircuit(request, "leaf", [{ id: "pin", type: "INPUT" }]);
  const parent = await saveCircuit(request, "parent", [placement("leaf", leaf.id)]);
  const grandparent = await saveCircuit(request, "grandparent", [placement("parent", parent.id)]);
  const clock = await saveCircuit(request, "clock", [{ id: "clock", type: "CLOCK" }]);
  const broken = circuitContents([placement("clock", clock.id)]);
  const brokenId = randomUUID();
  // An external file edit can bypass the companion's save validation.
  await writeFile(join(workspace, "stateful-wrapper.json"), JSON.stringify({
    ...broken, id: brokenId, revision: randomUUID(), version: 2,
  }));

  const choices = async (root) => (await (await request(`/subcircuits?rootId=${root}`)).json()).map(({ name }) => name);
  assert.deepEqual(await choices(leaf.id), []);
  assert.deepEqual(await choices(parent.id), ["leaf"]);
  assert.deepEqual(await choices(grandparent.id), ["leaf", "parent"]);

  const recursive = await request(`/circuits/${leaf.id}`, "PUT", {
    baseRevision: leaf.revision, ...circuitContents([placement("grandparent", grandparent.id)]),
  });
  assert.equal(recursive.status, 400);
  assert.match((await recursive.json()).error, /recursive subcircuit reference.*grandparent\/parent\/leaf/);
  const stateful = await request("/circuits", "POST", {
    name: "nested-clock", ...circuitContents([placement("wrapper", brokenId)]),
  });
  assert.equal(stateful.status, 400);
  assert.match((await stateful.json()).error, /wrapper\/clock\/clock.*must be combinational/);
});

test("repeated nested placements count toward a saved dependent's expansion limit", { timeout: 15_000 }, async (t) => {
  const { request } = await openWorkspace(t);
  const inputs = Array.from({ length: 62 }, (_, index) => ({ id: `i${index}`, type: "INPUT" }));
  const leaf = await saveCircuit(request, "leaf", inputs);
  const copies = (count, id) => Array.from({ length: count }, (_, index) => placement(`p${index}`, id));
  const parent = await saveCircuit(request, "parent", copies(4, leaf.id));
  const grandparent = await saveCircuit(request, "grandparent", copies(4, parent.id));

  // Four copies of (4 placements + 4 × 62 inputs), plus four root placements, are 1,012 components.
  // Adding a single input adds 16 expanded components and takes only the grandparent over the limit.
  const expandedLeaf = await request(`/circuits/${leaf.id}`, "PUT", {
    baseRevision: leaf.revision, ...circuitContents([...inputs, { id: "extra", type: "INPUT" }]),
  });
  assert.equal(expandedLeaf.status, 400);
  assert.match((await expandedLeaf.json()).error, /Saved circuit grandparent: expanded circuit exceeds 1,024 components/);
  assert.deepEqual((await (await request(`/circuits/${leaf.id}`)).json()).circuit, leaf);

  const oversized = await request(`/circuits/${grandparent.id}`, "PUT", {
    baseRevision: grandparent.revision, ...circuitContents(copies(5, parent.id)),
  });
  assert.equal(oversized.status, 400);
  assert.match((await oversized.json()).error, /expanded circuit exceeds 1,024 components/);
});

test("a child width change cannot break a saved bus connection", { timeout: 15_000 }, async (t) => {
  const { request } = await openWorkspace(t);
  const child = await saveCircuit(request, "child", [{ id: "data", type: "INPUT", width: 4 }]);
  const parent = await saveCircuit(request, "parent", [
    { id: "source", type: "INPUT", width: 4 }, placement("child", child.id),
  ], [wire("source", "out", "child", "data")]);
  const wrapper = await saveCircuit(request, "wrapper", [
    { id: "source", type: "INPUT", width: 4 }, placement("parent", parent.id),
  ], [wire("source", "out", "parent", "source")]);
  const response = await request(`/circuits/${child.id}`, "PUT", {
    baseRevision: child.revision, ...circuitContents([{ id: "data", type: "INPUT", width: 2 }]),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Saved circuit .*width mismatch.*4 bits.*2 bits/);
  for (const saved of [child, parent, wrapper]) {
    assert.deepEqual((await (await request(`/circuits/${saved.id}`)).json()).circuit, saved);
  }
});
