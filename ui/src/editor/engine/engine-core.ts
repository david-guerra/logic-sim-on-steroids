import type { Circuit, Signals, Snapshot, Wire } from "../../../../engine/types";
import { levelFromSignal, type CircuitEngine, type Levels } from "./circuit-engine";

/** The part of the wasm-bindgen `CircuitSimulator` the engine uses. */
export interface SimulatorHandle {
  update(inputsJson: string, advanceClock: boolean): string;
  free(): void;
}

/** Validates a netlist and starts simulating it. Throws the engine's reason when the netlist is invalid. */
export type CreateSimulator = (netlist: Circuit) => SimulatorHandle;

/** The engine's answers, computed synchronously. The worker and the in-page engine both serve these. */
export type EngineCore = { [K in keyof Omit<CircuitEngine, "dispose">]: (...args: Parameters<CircuitEngine[K]>) =>
  Awaited<ReturnType<CircuitEngine[K]>> } & { dispose(): void };

/** The engine's reason for an error, as the editor shows it. */
export function reasonOf(error: unknown) {
  // Engine messages number wires by index, which means little on a canvas.
  return (error instanceof Error ? error.message : String(error)).replace(/^wire \d+: /, "");
}

function levelsOf(netlist: Circuit, { signals }: Snapshot): Levels {
  return Uint8Array.from(netlist.components, ({ id }) => levelFromSignal(signals[id]));
}

/** The values in `inputs` that belong to the netlist's INPUT components. */
function inputsOf(netlist: Circuit, inputs: Signals): Signals {
  return Object.fromEntries(netlist.components
    .filter(({ type, id }) => type === "INPUT" && Object.hasOwn(inputs, id))
    .map(({ id }) => [id, inputs[id]]));
}

/** Answers the engine's questions with one running simulation, built by `createSimulator`. */
export function createEngineCore(createSimulator: CreateSimulator): EngineCore {
  let running: { netlist: Circuit; simulator: SimulatorHandle } | undefined;

  function rejection(netlist: Circuit) {
    try {
      createSimulator(netlist).free();
      return null;
    } catch (error) {
      return reasonOf(error);
    }
  }

  return {
    load(netlist, inputs) {
      // An empty canvas has nothing to simulate. Rust validates every nonempty netlist.
      if (netlist.components.length === 0) {
        running?.simulator.free();
        running = undefined;
        return new Uint8Array();
      }
      let simulator: SimulatorHandle;
      let snapshot: Snapshot;
      try {
        simulator = createSimulator(netlist);
      } catch (error) {
        throw new Error(reasonOf(error));
      }
      try {
        snapshot = JSON.parse(simulator.update(JSON.stringify(inputsOf(netlist, inputs)), false)) as Snapshot;
      } catch (error) {
        simulator.free();
        throw new Error(reasonOf(error));
      }
      running?.simulator.free();
      running = { netlist, simulator };
      return levelsOf(netlist, snapshot);
    },
    checkWires(netlist, wires: Wire[]) {
      return wires.map((wire) => rejection({ ...netlist, wires: [...netlist.wires, wire] }));
    },
    setInputs(changes) {
      if (!running) throw new Error("there is no circuit to simulate");
      const { netlist, simulator } = running;
      try {
        return levelsOf(netlist, JSON.parse(simulator.update(JSON.stringify(changes), false)) as Snapshot);
      } catch (error) {
        throw new Error(reasonOf(error));
      }
    },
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
    load: (netlist, inputs) => call(() => core.load(netlist, inputs)),
    checkWires: (netlist, wires) => call(() => core.checkWires(netlist, wires)),
    setInputs: (changes) => call(() => core.setInputs(changes)),
    dispose: () => core.dispose(),
  };
}
