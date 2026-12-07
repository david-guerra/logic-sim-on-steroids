import { createSimulator } from "../../simulator";
import { createEngineCore, reasonOf } from "./engine-core";
import type { EngineRequest, EngineResponse } from "./engine-protocol";

const core = createEngineCore(createSimulator);

function answer({ method, params }: EngineRequest): unknown {
  switch (method) {
    case "load": return core.load(...params);
    case "checkWires": return core.checkWires(...params);
    case "setInputs": return core.setInputs(...params);
    case "stepClock": return core.stepClock(...params);
  }
}

addEventListener("message", ({ data }: MessageEvent<EngineRequest>) => {
  let response: EngineResponse;
  let transfer: Transferable[] = [];
  try {
    const result = answer(data);
    if (result instanceof Uint8Array) transfer = [result.buffer];
    response = { id: data.id, result };
  } catch (error) {
    response = { id: data.id, error: reasonOf(error) };
  }
  postMessage(response, { transfer });
});
