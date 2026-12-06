import { fromJsonSchema } from "@modelcontextprotocol/server";
import netlist from "../../engine/circuit.schema.json";
import type { Circuit, Signals } from "../../engine/types";

const circuit = {
  title: netlist.title,
  type: "object",
  additionalProperties: netlist.additionalProperties,
  required: netlist.required,
  properties: netlist.properties,
};

export const showSchema = fromJsonSchema<{ circuit: Circuit }>({
  type: "object",
  additionalProperties: false,
  required: ["circuit"],
  properties: { circuit },
});

export const simulateSchema = fromJsonSchema<{ circuit: Circuit; input_sequence: Signals[] }>({
  type: "object",
  additionalProperties: false,
  required: ["circuit", "input_sequence"],
  properties: {
    circuit,
    input_sequence: {
      type: "array",
      minItems: 1,
      maxItems: 512,
      description: "One INPUT ID to signal map per simulation step. Use {} to advance the clocks without changing inputs.",
      items: {
        type: "object",
        maxProperties: 128,
        propertyNames: { pattern: "^[A-Za-z][A-Za-z0-9_-]{0,31}$" },
        additionalProperties: { enum: [0, 1, "X"] },
      },
    },
  },
});
