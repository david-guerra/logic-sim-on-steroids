import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdtemp, open, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Circuit } from "../../engine/types";
import type { SavedCircuit } from "./companion-protocol";

export const MAX_CIRCUIT_BYTES = 256 * 1024;
const uuid = z.uuid();
const circuitContents = z.object({
  netlist: z.custom<Circuit>((value) => value !== null && typeof value === "object"),
  positions: z.record(z.string(), z.strictObject({ x: z.number().nonnegative(), y: z.number().nonnegative() })),
});
const savedCircuit = circuitContents.extend({ version: z.literal(1), id: uuid, revision: uuid });
const newCircuit = circuitContents.extend({
  name: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 _-]{0,79}$/, "Use 1–80 letters, numbers, spaces, hyphens or underscores for the name."),
});
const circuitUpdate = circuitContents.extend({ baseRevision: uuid });

export class WorkspaceError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function isFileError(error: unknown, ...codes: string[]) {
  return error instanceof Error && "code" in error && codes.some((code) => code === error.code);
}

export function openWorkspace(directory: string, validateNetlist: (netlist: Circuit) => void) {
  let pendingSave = Promise.resolve();

  function validate({ netlist, positions }: z.infer<typeof circuitContents>) {
    try {
      validateNetlist(netlist);
    } catch (error) {
      throw new WorkspaceError(400, error instanceof Error ? error.message : String(error));
    }
    if (Object.keys(positions).length !== netlist.components.length
      || netlist.components.some(({ id }) => !Object.hasOwn(positions, id))) {
      throw new WorkspaceError(400, "Provide one position for every component ID.");
    }
  }

  async function readCircuit(path: string) {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size > MAX_CIRCUIT_BYTES) return;
      const parsed = savedCircuit.safeParse(JSON.parse(await file.readFile("utf8")));
      if (!parsed.success) return;
      validate(parsed.data);
      return parsed.data;
    } finally {
      await file.close();
    }
  }

  async function scan() {
    const circuits = new Map<string, { filename: string; name: string; circuit: SavedCircuit }>();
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
      if (circuits.has(circuit.id)) throw new WorkspaceError(409, `More than one file has circuit ID ${circuit.id}.`);
      circuits.set(circuit.id, { filename: entry.name, name: entry.name.replace(/\.json$/i, ""), circuit });
    }
    return circuits;
  }

  async function find(id: string) {
    const saved = (await scan()).get(id);
    if (!saved) throw new WorkspaceError(404, "The saved circuit was not found.");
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
    let filename: string;
    let name: string;
    let contents: z.infer<typeof circuitContents>;
    if (id === undefined) {
      ({ name, ...contents } = newCircuit.parse(body));
      validate(contents);
      filename = `${name}.json`;
    } else {
      const { baseRevision, ...proposed } = circuitUpdate.parse(body);
      validate(proposed);
      const current = await find(id);
      if (current.circuit.revision !== baseRevision) {
        return { conflict: current.circuit.revision };
      }
      ({ filename, name } = current);
      contents = proposed;
    }

    const circuit: SavedCircuit = { version: 1, id: id ?? randomUUID(), revision: randomUUID(), ...contents };
    await replaceFile(filename, circuit, id === undefined);
    return { saved: { name, circuit } };
  }

  async function summaries(rootId?: string, combinationalOnly = false) {
    return [...(await scan()).values()]
      .filter(({ circuit }) => !combinationalOnly || (circuit.id !== rootId
        && circuit.netlist.components.every(({ type }) => type !== "CLOCK" && type !== "DFF")))
      .map(({ name, circuit: { id, revision } }) => ({ name, id, revision }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  return {
    list: () => summaries(),
    listSubcircuits: (rootId?: string) => summaries(rootId, true),
    async read(id: string) {
      const { name, circuit } = await find(id);
      return { name, circuit };
    },
    save(body: unknown, id?: string) {
      const saved = pendingSave.then(() => commit(body, id));
      pendingSave = saved.then(() => undefined, () => undefined);
      return saved;
    },
  };
}
