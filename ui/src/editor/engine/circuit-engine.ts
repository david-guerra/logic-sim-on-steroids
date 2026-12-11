import type { AuthoringCircuit, AuthoringWire, ResolvedCircuit, CircuitValue, CircuitValues, Signal } from "../../../../engine/types";

/**
 * Signal levels for a netlist's components, in the order the netlist lists them: 0, 1, or {@link UNKNOWN} for X.
 * A component's level is the value on its output pin.
 */
export interface Levels {
  components: Uint8Array;
  pins: Readonly<Record<string, number>>;
  buses?: { components: Readonly<Record<string, string>>; pins: Readonly<Record<string, string>> };
}

export interface RefreshResult {
  levels: Levels;
  preservedRun: boolean;
}

export type Resolution = Pick<ResolvedCircuit, "definitions" | "rootId">;

/** The level that stands for an unknown signal, X. */
export const UNKNOWN = 2;

/** The signal a level stands for. A missing level reads as X, like an undriven pin. */
export function signalFromLevel(level: number | undefined): Signal {
  return level === 0 ? 0 : level === 1 ? 1 : "X";
}

/** The level that stands for a signal. */
export function levelFromSignal(signal: CircuitValue | undefined) {
  return signal === 0 ? 0 : signal === 1 ? 1 : UNKNOWN;
}

/**
 * The Rust engine as the editor uses it. Every call is answered in the order it was made. Rejections carry the
 * engine's reason as the error message, the same rule MCP callers see.
 */
export interface CircuitEngine {
  /**
   * Validates a netlist and replaces the running simulation with a fresh one, using `inputs` as starting values
   * for its INPUT components. An empty netlist stops the simulation. Keeps the running simulation when invalid.
   */
  load(netlist: AuthoringCircuit, inputs: CircuitValues, resolution?: Resolution): Promise<Levels>;
  /** Loads refreshed definitions, preserving the simulation when the compiled graph is equivalent. */
  refresh(netlist: AuthoringCircuit, inputs: CircuitValues, resolution?: Resolution): Promise<RefreshResult>;
  /** Sets aside the current run while the editor opens a subcircuit. */
  suspendRun(): Promise<void>;
  /** Frees the current run and restores the most recently suspended run. */
  resumeRun(): Promise<void>;
  /** Frees runs from the abandoned navigation path. */
  clearSuspendedRuns(): Promise<void>;
  /** For each candidate wire, the engine's reason for rejecting `netlist` with that wire added, or null when valid. */
  checkWires(netlist: AuthoringCircuit, wires: AuthoringWire[], resolution?: Resolution): Promise<(string | null)[]>;
  /** Sets INPUT values on the running simulation and settles it. */
  setInputs(changes: CircuitValues): Promise<Levels>;
  /** Toggles all CLOCK components and settles the running simulation. */
  stepClock(): Promise<Levels>;
  dispose(): void;
}
