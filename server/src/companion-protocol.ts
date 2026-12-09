import type { AuthoringCircuit, Circuit } from "../../engine/types";

export const COMPANION_HOST = "127.0.0.1";
export const COMPANION_PORT = 43167;
export const COMPANION_URL = `http://${COMPANION_HOST}:${COMPANION_PORT}`;
export const WORKSPACE_HEADER = "X-Logic-Sim-Workspace";

export interface WorkspaceIdentity {
  workspaceId: string;
}

export interface CircuitContents {
  netlist: AuthoringCircuit;
  positions: Record<string, { x: number; y: number }>;
}

interface SavedCircuitIdentity {
  id: string;
  revision: string;
}

export type SavedCircuit = SavedCircuitIdentity & Pick<CircuitContents, "positions"> & (
  { version: 1; netlist: Circuit } | { version: 2 | 3; netlist: AuthoringCircuit }
);

export interface SavedCircuitEntry {
  name: string;
  circuit: SavedCircuit;
}

export interface SavedCircuitSummary {
  id: string;
  name: string;
  revision: string;
}

export interface CircuitDefinition {
  name: string;
  revision: string;
  netlist: AuthoringCircuit;
}

export type ResolvedSavedCircuit = SavedCircuitEntry & { definitions: Record<string, CircuitDefinition> };
