import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { McpServer } from "@modelcontextprotocol/server";
import metadata from "../../package.json";
import { CircuitSimulator, initSync } from "../../engine/pkg/engine.js";
import wasm from "../../engine/pkg/engine_bg.wasm";
import type { Circuit, Snapshot } from "../../engine/types";
import { showSchema, simulateSchema } from "./schema";

const VIEW_URI = "ui://logic-sim/index.html";
const PIN_GUIDE = "Use out on INPUT, CLOCK, and gates, q on DFF, a and b on binary gates, in on NOT and OUTPUT, and d and clk on DFF. Set optional initial values on INPUT and DFF only. Signals are 0, 1, or \"X\".";

function withSimulator<T>(circuit: Circuit, run: (simulator: CircuitSimulator) => T): T {
  const simulator = new CircuitSimulator(JSON.stringify(circuit));
  try {
    return run(simulator);
  } finally {
    simulator.free();
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toolError(error: unknown) {
  return { isError: true, content: [{ type: "text" as const, text: errorMessage(error) }] };
}

export function createServer(loadViewHtml: () => Promise<string>): McpServer {
  initSync({ module: wasm });
  const server = new McpServer(
    { name: metadata.name, version: metadata.version },
    { instructions: "Use show_circuit when asked to display an interactive circuit. Use simulate to compute output values for an input sequence." },
  );

  server.registerTool("simulate", {
    title: "Simulate logic circuit",
    description: "Simulate a JSON logic netlist and return OUTPUT values by component ID for each step. Each step applies the supplied INPUT changes, holds omitted inputs, then toggles every CLOCK and samples DFFs on known rising edges. " + PIN_GUIDE,
    inputSchema: simulateSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }, ({ circuit, input_sequence }) => {
    try {
      const trace = withSimulator(circuit, (simulator) =>
        input_sequence.map((inputs, step) => {
          try {
            const { outputs } = JSON.parse(simulator.update(JSON.stringify(inputs), true)) as Snapshot;
            return { step, outputs };
          } catch (error) {
            throw new Error(`input_sequence[${step}]: ${errorMessage(error)}`);
          }
        }),
      );
      return {
        structuredContent: { trace },
        content: [{ type: "text" as const, text: JSON.stringify({ trace }) }],
      };
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppTool(server, "show_circuit", {
    title: "Show interactive logic circuit",
    description: "Show a JSON logic netlist in chat as an interactive SVG circuit with clickable INPUTs and live signal values. Set initial: 0 on INPUTs if the user should start from a known low state. " + PIN_GUIDE,
    inputSchema: showSchema,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: VIEW_URI, visibility: ["model"] } },
  }, ({ circuit }) => {
    try {
      const initial = withSimulator(circuit, (simulator) => JSON.parse(simulator.snapshot()) as Snapshot);
      const outputs = Object.entries(initial.outputs).map(([id, signal]) => `${id} = ${signal}`);
      const summary = outputs.length ? `Initial outputs: ${outputs.join(", ")}.` : "There are no OUTPUT components.";
      return {
        structuredContent: { circuit, initial },
        content: [{ type: "text" as const, text: `Circuit with ${circuit.components.length} components and ${circuit.wires.length} wires. ${summary}` }],
      };
    } catch (error) {
      return toolError(error);
    }
  });

  registerAppResource(server, "Logic circuit view", VIEW_URI, {}, async () => ({
    contents: [{ uri: VIEW_URI, mimeType: RESOURCE_MIME_TYPE, text: await loadViewHtml() }],
  }));

  return server;
}
