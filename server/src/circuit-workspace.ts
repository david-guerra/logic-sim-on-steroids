import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdtemp, open, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { AuthoringCircuit, Circuit, ResolvedCircuit } from "../../engine/types";
import type { CircuitDefinition, SavedCircuit, SavedCircuitEntry } from "./companion-protocol";

export const MAX_CIRCUIT_BYTES = 256 * 1024;
const uuid = z.uuid();
const endpointShape = z.object({ component: z.string(), pin: z.string() });
const netlistShape = z.object({
  components: z.array(z.union([
    z.object({ id: z.string(), type: z.literal("SUBCIRCUIT"), circuitId: z.string() }),
    z.object({ id: z.string(), type: z.string().refine((type) => type !== "SUBCIRCUIT") }),
  ])),
  wires: z.array(z.object({ from: endpointShape, to: endpointShape })),
});
// Keep the original netlist for Rust's strict parsing and validation. This check is for safe indexing.
const hasNetlistShape = (value: unknown) => netlistShape.safeParse(value).success;
const circuitContents = z.object({
  netlist: z.custom<AuthoringCircuit>(hasNetlistShape),
  positions: z.record(z.string(), z.strictObject({ x: z.number().nonnegative(), y: z.number().nonnegative() })),
});
const savedContents = circuitContents.extend({ id: uuid, revision: uuid });
const savedCircuit = z.discriminatedUnion("version", [
  savedContents.extend({
    version: z.literal(1),
    netlist: z.custom<Circuit>((value) => {
      const parsed = netlistShape.safeParse(value);
      return parsed.success && parsed.data.components.every(({ type }) => type !== "SUBCIRCUIT");
    }),
  }),
  savedContents.extend({ version: z.literal(2) }),
]);
const newCircuit = circuitContents.extend({
  name: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 _-]{0,79}$/, "Use 1–80 letters, numbers, spaces, hyphens or underscores for the name."),
});
const circuitUpdate = circuitContents.extend({ baseRevision: uuid });
const definitionRequest = z.strictObject({ circuitIds: z.array(z.string()), rootId: uuid.optional() });

export class WorkspaceError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function isFileError(error: unknown, ...codes: string[]) {
  return error instanceof Error && "code" in error && codes.some((code) => code === error.code);
}

type WorkspaceIndex = Map<string, SavedCircuitEntry & { filename: string; invalidFlat?: boolean }>;

function referencedIds(netlist: AuthoringCircuit) {
  return netlist.components.flatMap((part) => part.type === "SUBCIRCUIT" ? [part.circuitId] : []);
}

function resolveDefinitions(circuitIds: string[], circuits: WorkspaceIndex, rootId?: string) {
  const definitions = new Map<string, CircuitDefinition>();
  const pending = new Set(circuitIds);
  for (const id of pending) {
    if (id === rootId) continue;
    const saved = circuits.get(id);
    if (!saved) continue; // The compiler reports a missing reference with its placement path.
    const { name, circuit: { revision, netlist } } = saved;
    definitions.set(id, { name, revision, netlist });
    for (const childId of referencedIds(netlist)) pending.add(childId);
  }
  return Object.fromEntries(definitions);
}

/** Compile the available wiring when missing definitions prevent a complete check. */
function availableHierarchy({ root, rootId, definitions }: ResolvedCircuit): ResolvedCircuit {
  function available(netlist: AuthoringCircuit): AuthoringCircuit {
    const missing = new Set(netlist.components.flatMap((part) =>
      part.type === "SUBCIRCUIT" && part.circuitId !== rootId && !Object.hasOwn(definitions, part.circuitId)
        ? [part.id] : []));
    if (missing.size === 0) return netlist;
    return {
      components: netlist.components.filter(({ id }) => !missing.has(id)),
      wires: netlist.wires.filter(({ from, to }) => !missing.has(from.component) && !missing.has(to.component)),
    };
  }
  return {
    root: available(root), rootId,
    definitions: Object.fromEntries(Object.entries(definitions).map(([id, netlist]) => [id, available(netlist)])),
  };
}

function hasStatefulParts(netlist: AuthoringCircuit) {
  return netlist.components.some(({ type }) => type === "CLOCK" || type === "DFF");
}

/** A missing definition elsewhere can prevent the compiler from reaching these placements. */
function brokenPlacement(dependent: AuthoringCircuit, previous: SavedCircuit, next: SavedCircuit) {
  const placements = new Set(dependent.components.flatMap((part) =>
    part.type === "SUBCIRCUIT" && part.circuitId === next.id ? [part.id] : []));
  if (placements.size === 0) return;
  if (hasStatefulParts(next.netlist) && !hasStatefulParts(previous.netlist)) {
    return `subcircuit ${[...placements][0]}: referenced circuits must be combinational`;
  }
  const before = new Map(previous.netlist.components.map(({ id, type }) => [id, type]));
  const after = new Map(next.netlist.components.map(({ id, type }) => [id, type]));
  for (const [index, { from, to }] of dependent.wires.entries()) {
    if (placements.has(from.component) && before.get(from.pin) === "OUTPUT" && after.get(from.pin) !== "OUTPUT") {
      return `wire ${index}: invalid output pin ${from.component}.${from.pin}`;
    }
    if (placements.has(to.component) && before.get(to.pin) === "INPUT" && after.get(to.pin) !== "INPUT") {
      return `wire ${index}: invalid input pin ${to.component}.${to.pin}`;
    }
  }
}

export function openWorkspace(directory: string, validators: {
  flat: (netlist: AuthoringCircuit) => void;
  resolved: (hierarchy: ResolvedCircuit) => void;
}) {
  let pendingSave = Promise.resolve();

  function validatePositions({ netlist, positions }: z.infer<typeof circuitContents>) {
    if (Object.keys(positions).length !== netlist.components.length
      || netlist.components.some(({ id }) => !Object.hasOwn(positions, id))) {
      throw new WorkspaceError(400, "Provide one position for every component ID.");
    }
  }

  function circuitProblem(circuit: SavedCircuit, circuits: WorkspaceIndex, availableOnly = false) {
    try {
      if (circuit.version === 1) validators.flat(circuit.netlist);
      else {
        const definitions = Object.entries(resolveDefinitions(referencedIds(circuit.netlist), circuits, circuit.id));
        const hierarchy = { root: circuit.netlist, rootId: circuit.id,
          definitions: Object.fromEntries(definitions.map(([id, definition]) => [id, definition.netlist])) };
        validators.resolved(availableOnly ? availableHierarchy(hierarchy) : hierarchy);
      }
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }

  function validateDependents(circuits: WorkspaceIndex, committed: WorkspaceIndex, previous: SavedCircuit, next: SavedCircuit) {
    for (const { name, circuit } of circuits.values()) {
      if (circuit.id === next.id || !circuit.netlist.components.some((part) =>
        part.type === "SUBCIRCUIT" && part.circuitId === next.id)) continue;
      const problem = circuitProblem(circuit, committed);
      if (problem === undefined) continue;
      const before = circuitProblem(circuit, circuits);
      let newProblem: string | undefined = problem;
      if (before !== undefined) {
        const availableProblem = circuitProblem(circuit, committed, true);
        newProblem = brokenPlacement(circuit.netlist, previous, next)
          ?? (availableProblem !== undefined && availableProblem !== circuitProblem(circuit, circuits, true)
            ? availableProblem : undefined);
      }
      if (newProblem !== undefined) throw new WorkspaceError(400, `Saved circuit ${name}: ${newProblem}`);
    }
  }

  async function readCircuit(path: string) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > MAX_CIRCUIT_BYTES) return;
      const parsed = savedCircuit.safeParse(JSON.parse(await file.readFile("utf8")));
      if (!parsed.success) return;
      validatePositions(parsed.data);
      return parsed.data;
    } finally {
      await file.close();
    }
  }

  async function scan() {
    const circuits: WorkspaceIndex = new Map();
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      let circuit;
      try {
        circuit = await readCircuit(join(directory, entry.name));
      } catch (error) {
        if (error instanceof SyntaxError || error instanceof WorkspaceError || isFileError(error, "ENOENT", "ELOOP")) continue;
        throw error;
      }
      if (!circuit) continue;
      // Retain a readable invalid definition for hierarchy diagnostics. A valid file takes precedence.
      const invalidFlat = circuit.version === 1 && circuitProblem(circuit, circuits) !== undefined;
      const existing = circuits.get(circuit.id);
      if (existing && invalidFlat) continue;
      if (existing && !existing.invalidFlat) throw new WorkspaceError(409, `More than one file has circuit ID ${circuit.id}.`);
      circuits.set(circuit.id, { filename: entry.name, name: entry.name.replace(/\.json$/i, ""), circuit, invalidFlat });
    }
    return circuits;
  }

  function find(circuits: WorkspaceIndex, id: string) {
    const saved = circuits.get(id);
    if (!saved || saved.invalidFlat) throw new WorkspaceError(404, "The saved circuit was not found.");
    return saved;
  }

  async function replaceFile(filename: string, circuit: SavedCircuit, creating: boolean) {
    const target = join(directory, filename);
    // Stage in a subfolder on the same filesystem so readers never list a pending save.
    const staging = await mkdtemp(join(directory, ".logic-sim-"));
    const temporary = join(staging, "circuit.json");
    try {
      await writeFile(temporary, JSON.stringify(circuit) + "\n", { flag: "wx", mode: 0o600, flush: true });
      if (creating) await link(temporary, target);
      else await rename(temporary, target);
    } catch (error) {
      if (isFileError(error, "EEXIST")) throw new WorkspaceError(409, "That circuit name is already in use.");
      throw error;
    } finally {
      await rm(staging, { recursive: true, force: true }).catch((error: unknown) => console.error(error));
    }
  }

  /** Keep validation, the revision check and publication in one turn of the save queue. */
  async function commit(body: unknown, id?: string) {
    const circuits = await scan();
    let filename: string;
    let name: string;
    let contents: z.infer<typeof circuitContents>;
    if (id === undefined) {
      ({ name, ...contents } = newCircuit.parse(body));
      filename = `${name}.json`;
    } else {
      const { baseRevision, ...proposed } = circuitUpdate.parse(body);
      const current = find(circuits, id);
      if (current.circuit.revision !== baseRevision) {
        return { conflict: current.circuit.revision };
      }
      ({ filename, name } = current);
      contents = proposed;
    }

    validatePositions(contents);
    const identity = { id: id ?? randomUUID(), revision: randomUUID() };
    const circuit: SavedCircuit = contents.netlist.components.some(({ type }) => type === "SUBCIRCUIT")
      ? { version: 2, ...identity, ...contents }
      : { version: 1, ...identity, positions: contents.positions, netlist: contents.netlist as Circuit };
    const problem = circuitProblem(circuit, circuits);
    if (problem !== undefined) throw new WorkspaceError(400, problem);
    const previous = circuits.get(circuit.id);
    if (previous) {
      const committed = new Map(circuits).set(circuit.id, { filename, name, circuit });
      validateDependents(circuits, committed, previous.circuit, circuit);
    }
    await replaceFile(filename, circuit, id === undefined);
    return { saved: { name, circuit } };
  }

  async function summaries(rootId?: string, combinationalOnly = false) {
    return [...(await scan()).values()]
      .filter(({ circuit, invalidFlat }) => !invalidFlat && (!combinationalOnly || (circuit.id !== rootId
        && !hasStatefulParts(circuit.netlist))))
      .map(({ name, circuit: { id, revision } }) => ({ name, id, revision }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  return {
    list: () => summaries(),
    listSubcircuits: (rootId?: string) => summaries(rootId, true),
    async read(id: string) {
      const { name, circuit } = find(await scan(), id);
      return { name, circuit };
    },
    async readResolved(id: string) {
      const circuits = await scan();
      const { name, circuit } = find(circuits, id);
      return { name, circuit, definitions: resolveDefinitions(referencedIds(circuit.netlist), circuits, id) };
    },
    async resolveSubcircuits(body: unknown) {
      const { circuitIds, rootId } = definitionRequest.parse(body);
      return resolveDefinitions(circuitIds, await scan(), rootId);
    },
    save(body: unknown, id?: string) {
      const saved = pendingSave.then(() => commit(body, id));
      pendingSave = saved.then(() => undefined, () => undefined);
      return saved;
    },
  };
}
