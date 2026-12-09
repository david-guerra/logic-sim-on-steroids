import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdtemp, open, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { usesBusFormat, type AuthoringCircuit, type Circuit, type ResolvedCircuit } from "../../engine/types";
import type { CircuitDefinition, ResolvedSavedCircuit, SavedCircuit, SavedCircuitEntry } from "./companion-protocol";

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
  savedContents.extend({ version: z.literal(2), netlist: z.custom<AuthoringCircuit>((value) =>
    hasNetlistShape(value) && !usesBusFormat(value as AuthoringCircuit)) }),
  savedContents.extend({ version: z.literal(3) }),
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

function idsWithDependents(circuits: WorkspaceIndex, roots: string[]) {
  const parentsByChild = new Map<string, Set<string>>();
  for (const { circuit } of circuits.values()) {
    for (const childId of referencedIds(circuit.netlist)) {
      let parents = parentsByChild.get(childId);
      if (!parents) {
        parents = new Set();
        parentsByChild.set(childId, parents);
      }
      parents.add(circuit.id);
    }
  }
  const affected = new Set(roots);
  for (const id of affected) {
    for (const parent of parentsByChild.get(id) ?? []) affected.add(parent);
  }
  return affected;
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

function hasStatefulParts(netlist: AuthoringCircuit) {
  return netlist.components.some(({ type }) => type === "CLOCK" || type === "DFF");
}

export function openWorkspace(directory: string, checkDirectory: () => Promise<void>, validators: {
  flat: (netlist: AuthoringCircuit) => void;
  resolved: (hierarchy: ResolvedCircuit) => void;
  inspect: (hierarchy: ResolvedCircuit) => string[];
}) {
  let pendingSave = Promise.resolve();

  function validatePositions({ netlist, positions }: z.infer<typeof circuitContents>) {
    if (Object.keys(positions).length !== netlist.components.length
      || netlist.components.some(({ id }) => !Object.hasOwn(positions, id))) {
      throw new WorkspaceError(400, "Provide one position for every component ID.");
    }
  }

  function circuitProblems(circuit: SavedCircuit, circuits: WorkspaceIndex, inspect = false): string[] {
    try {
      if (circuit.version === 1) validators.flat(circuit.netlist);
      else {
        const definitions = Object.entries(resolveDefinitions(referencedIds(circuit.netlist), circuits, circuit.id));
        const hierarchy = { root: circuit.netlist, rootId: circuit.id,
          definitions: Object.fromEntries(definitions.map(([id, definition]) => [id, definition.netlist])) };
        if (inspect) return validators.inspect(hierarchy);
        validators.resolved(hierarchy);
      }
      return [];
    } catch (error) {
      return [error instanceof Error ? error.message : String(error)];
    }
  }

  function validateDependents(circuits: WorkspaceIndex, committed: WorkspaceIndex, changedId: string) {
    const dependents = idsWithDependents(circuits, [changedId]);
    dependents.delete(changedId);
    for (const id of dependents) {
      const { name, circuit } = find(circuits, id);
      const [problem] = circuitProblems(circuit, committed);
      if (problem === undefined) continue;
      if (circuitProblems(circuit, circuits).length === 0) {
        throw new WorkspaceError(400, `Saved circuit ${name}: ${problem}`);
      }
      const before = new Set(circuitProblems(circuit, circuits, true));
      const newProblem = circuitProblems(circuit, committed, true).find((issue) => !before.has(issue));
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
    await checkDirectory();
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
      const invalidFlat = circuit.version === 1 && circuitProblems(circuit, circuits).length > 0;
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
      await checkDirectory();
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
    const circuit: SavedCircuit = usesBusFormat(contents.netlist)
      ? { version: 3, ...identity, ...contents }
      : contents.netlist.components.some(({ type }) => type === "SUBCIRCUIT")
        ? { version: 2, ...identity, ...contents }
        : { version: 1, ...identity, positions: contents.positions, netlist: contents.netlist as Circuit };
    const [problem] = circuitProblems(circuit, circuits);
    if (problem !== undefined) throw new WorkspaceError(400, problem);
    if (circuits.has(circuit.id)) {
      const committed = new Map(circuits).set(circuit.id, { filename, name, circuit });
      validateDependents(circuits, committed, circuit.id);
    }
    await replaceFile(filename, circuit, id === undefined);
    return { saved: { name, circuit } };
  }

  async function summaries(rootId?: string, combinationalOnly = false) {
    const circuits = await scan();
    const excluded = combinationalOnly ? idsWithDependents(circuits, [
      ...(rootId === undefined ? [] : [rootId]),
      ...[...circuits.values()].filter(({ circuit }) => hasStatefulParts(circuit.netlist)).map(({ circuit }) => circuit.id),
    ]) : new Set<string>();
    return [...circuits.values()]
      .filter(({ circuit, invalidFlat }) => !invalidFlat && !excluded.has(circuit.id))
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
    async readResolved(id: string): Promise<ResolvedSavedCircuit> {
      const circuits = await scan();
      const { name, circuit } = find(circuits, id);
      const placements = [...circuits.values()].flatMap(({ name: parentName, circuit: parent }) => {
        const count = parent.netlist.components.filter((part) => part.type === "SUBCIRCUIT" && part.circuitId === id).length;
        return count ? [{ parentId: parent.id, parentName, count }] : [];
      }).sort((a, b) => a.parentName.localeCompare(b.parentName) || a.parentId.localeCompare(b.parentId));
      return { name, circuit, definitions: resolveDefinitions(referencedIds(circuit.netlist), circuits, id), placements };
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
