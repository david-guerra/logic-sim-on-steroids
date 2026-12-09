import {
  COMPANION_URL, type CircuitContents, type CircuitDefinition, type ResolvedSavedCircuit, type SavedCircuitEntry,
  type SavedCircuitSummary,
} from "../../../../server/src/companion-protocol";

export class SaveConflict extends Error {}

export function createCompanionClient(code: string) {
  async function request<T>(path: string, method = "GET", data?: object): Promise<T> {
    let response: Response;
    try {
      response = await fetch(COMPANION_URL + path, {
        method,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
        headers: {
          Authorization: `Bearer ${code}`,
          ...(data && { "Content-Type": "application/json" }),
        },
        body: data && JSON.stringify(data),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") {
        throw new Error("The companion request timed out. Try again.");
      }
      throw new Error("Could not reach the companion. Check that it’s running and Firefox allows device access for this site, then try again.");
    }
    if (!response.ok) {
      const { error, currentRevision } = await response.json() as { error: string; currentRevision?: string };
      if (response.status === 409 && typeof currentRevision === "string") throw new SaveConflict(error);
      throw new Error(error);
    }
    return response.json() as Promise<T>;
  }

  const pathFor = (id: string) => `/circuits/${encodeURIComponent(id)}`;
  return {
    listSubcircuits: (rootId?: string) =>
      request<SavedCircuitSummary[]>(rootId ? `/subcircuits?rootId=${encodeURIComponent(rootId)}` : "/subcircuits"),
    resolveSubcircuits: (circuitIds: string[], rootId?: string) =>
      request<Record<string, CircuitDefinition>>("/subcircuits/resolve", "POST", { circuitIds, rootId }),
    list: () => request<SavedCircuitSummary[]>("/circuits"),
    openResolved: (id: string) => request<ResolvedSavedCircuit>(`${pathFor(id)}/resolved`),
    create: (name: string, contents: CircuitContents) =>
      request<SavedCircuitEntry>("/circuits", "POST", { name, ...contents }),
    update: ({ id, revision }: SavedCircuitSummary, contents: CircuitContents) =>
      request<SavedCircuitEntry>(pathFor(id), "PUT", { baseRevision: revision, ...contents }),
  };
}
