import { COMPANION_URL, type SavedCircuitEntry, type SavedCircuitSummary } from "./companion-protocol";

export function createWorkspaceClient(code: string) {
  async function get<T>(path: string): Promise<T> {
    let response: Response;
    try {
      response = await fetch(COMPANION_URL + path, {
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
        headers: { Authorization: `Bearer ${code}` },
      });
    } catch {
      throw new Error("Could not reach the local companion. Check that it is running and try again.");
    }
    if (response.status === 401) {
      throw new Error("Set LOGIC_SIM_PAIRING_CODE to the current companion pairing code and restart the MCP server.");
    }
    if (!response.ok) {
      const { error } = await response.json() as { error: string };
      throw new Error(error);
    }
    return response.json() as Promise<T>;
  }

  return {
    list: () => get<SavedCircuitSummary[]>("/circuits"),
    open: (id: string) => get<SavedCircuitEntry>(`/circuits/${encodeURIComponent(id)}`),
  };
}
