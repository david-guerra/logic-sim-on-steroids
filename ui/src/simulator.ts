import { CircuitSimulator, initSync } from "../../engine/pkg/engine.js";
import wasmUrl from "../../engine/pkg/engine_bg.wasm?inline";
import type { Circuit } from "../../engine/types";

let initialized = false;

export function createSimulator(circuit: Circuit) {
  if (!initialized) {
    // Both browser entry points use inline bytes, including in the MCP sandbox.
    const encoded = wasmUrl.slice(wasmUrl.indexOf(",") + 1);
    const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
    initSync({ module: bytes });
    initialized = true;
  }
  return new CircuitSimulator(JSON.stringify(circuit));
}
