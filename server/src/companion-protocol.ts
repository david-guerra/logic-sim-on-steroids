import type { AuthoringCircuit, Circuit } from "../../engine/types";

export const COMPANION_HOST = "127.0.0.1";
export const COMPANION_PORT = 43167;
export const COMPANION_URL = `http://${COMPANION_HOST}:${COMPANION_PORT}`;

export interface CircuitContents {
  netlist: Circuit;
  positions: Record<string, { x: number; y: number }>;
}

export interface SavedCircuit extends CircuitContents {
  version: 1;
  id: string;
  revision: string;
}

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
