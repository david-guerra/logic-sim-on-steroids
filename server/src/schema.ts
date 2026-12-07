import { fromJsonSchema } from "@modelcontextprotocol/server";
import netlist from "../../engine/circuit.schema.json";
import type { Circuit, Signals, Wire } from "../../engine/types";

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

const circuitId = {
  type: "string",
  format: "uuid",
  description: "Stable circuit ID from list_circuits.",
};

export const inspectCircuitSchema = fromJsonSchema<{ id: string }>({
  type: "object",
  additionalProperties: false,
  required: ["id"],
  properties: { id: circuitId },
});

export const replaceWireDriverSchema = fromJsonSchema<Wire & { id: string; base_revision: string }>({
  type: "object",
  additionalProperties: false,
  required: ["id", "base_revision", "from", "to"],
  properties: {
    id: circuitId,
    base_revision: {
      type: "string",
      format: "uuid",
      description: "Saved revision reviewed with inspect_circuit.",
    },
    ...netlist.properties.wires.items.properties,
  },
});

const signalSequence = {
  type: "array",
  minItems: 1,
  maxItems: 512,
  items: {
    type: "object",
    maxProperties: 128,
    propertyNames: { pattern: "^[A-Za-z][A-Za-z0-9_-]{0,31}$" },
    additionalProperties: { enum: [0, 1, "X"] },
  },
};

const inputSequence = {
  ...signalSequence,
  description: "One INPUT ID to signal map per simulation step. Use {} to advance the clocks without changing inputs.",
};

export const simulateSchema = fromJsonSchema<{ circuit: Circuit; input_sequence: Signals[] }>({
  type: "object",
  additionalProperties: false,
  required: ["circuit", "input_sequence"],
  properties: { circuit, input_sequence: inputSequence },
});

export const testCircuitSchema = fromJsonSchema<{ id: string; input_sequence: Signals[]; expected_outputs: Signals[] }>({
  type: "object",
  additionalProperties: false,
  required: ["id", "input_sequence", "expected_outputs"],
  properties: {
    id: circuitId,
    input_sequence: inputSequence,
    expected_outputs: {
      ...signalSequence,
      description: "One OUTPUT ID to expected signal map per input step. Omit an OUTPUT to skip checking it in that step.",
    },
  },
});
