import type { AuthoringCircuit, Signals, Snapshot } from "../../../../engine/types";
import { levelFromSignal, type CircuitEngine, type Levels, type Resolution } from "./circuit-engine";

/** The part of the wasm-bindgen `CircuitSimulator` the engine uses. */
export interface SimulatorHandle {
  snapshot(): string;
  same_graph(other: SimulatorHandle): boolean;
  update(inputsJson: string, advanceClock: boolean): string;
  free(): void;
}

/** Validates a netlist and starts simulating it. Throws the engine's reason when the netlist is invalid. */
export type CreateSimulator = (netlist: AuthoringCircuit, resolution?: Resolution) => SimulatorHandle;

/** The engine's answers, computed synchronously. The worker and the in-page engine both serve these. */
export type EngineCore = { [K in keyof Omit<CircuitEngine, "dispose">]: (...args: Parameters<CircuitEngine[K]>) =>
  Awaited<ReturnType<CircuitEngine[K]>> } & { dispose(): void };

/** The engine's reason for an error, as the editor shows it. */
export function reasonOf(error: unknown) {
  // Engine messages number wires by index, which means little on a canvas.
  return (error instanceof Error ? error.message : String(error)).replace(/^wire \d+: /, "");
}

function levelsOf(netlist: AuthoringCircuit, { signals, pin_signals = {} }: Snapshot): Levels {
  return {
    components: Uint8Array.from(netlist.components, ({ id }) => levelFromSignal(signals[id])),
    pins: Object.fromEntries(Object.entries(pin_signals).map(([pin, signal]) => [pin, levelFromSignal(signal)])),
  };
}

/** Answers the engine's questions with one running simulation, built by `createSimulator`. */
export function createEngineCore(createSimulator: CreateSimulator): EngineCore {
  let running: { netlist: AuthoringCircuit; simulator: SimulatorHandle } | undefined;

  function rejection(netlist: AuthoringCircuit, resolution?: Resolution) {
    try {
      createSimulator(netlist, resolution).free();
      return null;
    } catch (error) {
      return reasonOf(error);
    }
  }

  function update(changes: Signals, advanceClock: boolean) {
    if (!running) throw new Error("there is no circuit to simulate");
    const { netlist, simulator } = running;
    try {
      return levelsOf(netlist, JSON.parse(simulator.update(JSON.stringify(changes), advanceClock)) as Snapshot);
    } catch (error) {
      throw new Error(reasonOf(error));
    }
  }

  function load(netlist: AuthoringCircuit, inputs: Signals, resolution?: Resolution, preserveRun = false): Levels {
    // An empty canvas has nothing to simulate. Rust validates every nonempty netlist.
    if (netlist.components.length === 0) {
      running?.simulator.free();
      running = undefined;
      return { components: new Uint8Array(), pins: {} };
    }
    let candidate: SimulatorHandle | undefined;
    try {
      // Carried inputs are already present when the simulator records its initial clock levels.
      const components = netlist.components.map((part) => part.type === "INPUT" && Object.hasOwn(inputs, part.id)
        ? { ...part, initial: inputs[part.id] }
        : part);
      candidate = createSimulator({ ...netlist, components }, resolution);
      const retained = preserveRun && running?.simulator.same_graph(candidate) ? running.simulator : undefined;
      const simulator = retained ?? candidate;
      const levels = levelsOf(netlist, JSON.parse(simulator.snapshot()) as Snapshot);
      if (!retained) {
        running?.simulator.free();
        running = { netlist, simulator };
        candidate = undefined;
      }
      return levels;
    } catch (error) {
      throw new Error(reasonOf(error));
    } finally {
      candidate?.free();
    }
  }

  return {
    load,
    refresh: (netlist, inputs, resolution) => load(netlist, inputs, resolution, true),
    checkWires(netlist, wires, resolution) {
      return wires.map((wire) => rejection({ ...netlist, wires: [...netlist.wires, wire] }, resolution));
    },
    setInputs: (changes) => update(changes, false),
    stepClock: () => update({}, true),
    dispose() {
      running?.simulator.free();
      running = undefined;
    },
  };
}

/**
 * Serves an engine core on the page's own thread. Answers arrive on a later task, as they would from a worker,
 * so callers see the same ordering either way.
 */
export function createLocalEngine(core: EngineCore): CircuitEngine {
  let queue = Promise.resolve();
  function call<T>(work: () => T): Promise<T> {
    const answer = queue.then(() => new Promise<T>((resolve, reject) => {
      setTimeout(() => {
        try {
          resolve(work());
        } catch (error) {
          reject(error);
        }
      });
    }));
    queue = answer.then(() => undefined, () => undefined);
    return answer;
  }
  return {
    load: (...params) => call(() => core.load(...params)),
    refresh: (...params) => call(() => core.refresh(...params)),
    checkWires: (...params) => call(() => core.checkWires(...params)),
    setInputs: (changes) => call(() => core.setInputs(changes)),
    stepClock: () => call(() => core.stepClock()),
    dispose: () => core.dispose(),
  };
}
