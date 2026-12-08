import type { AuthoringComponent, AuthoringWire } from "../../../../engine/types";
import type { CircuitDefinition } from "../../../../server/src/companion-protocol";
import { PINS, PORT_OUT, pinY, type Point } from "../../circuit-pins";

export type Definitions = Readonly<Record<string, CircuitDefinition>>;

export const SUBCIRCUIT_WIDTH = 204;
export const SUBCIRCUIT_ROW = 18;

export interface PinDescriptor {
  id: string;
  direction: "input" | "output";
  offset: Point;
  unavailable?: true;
}

/** Visible pins in drawing order, with directions from the component or its saved definition. */
export function pinsFor(part: AuthoringComponent, definition?: CircuitDefinition, wires?: AuthoringWire[]): PinDescriptor[] {
  if (part.type !== "SUBCIRCUIT") {
    const pins: PinDescriptor[] = PINS[part.type].map((id) => ({
      id, direction: "input", offset: { x: 0, y: pinY(part, id) },
    }));
    if (part.type !== "OUTPUT") {
      pins.push({ id: part.type === "DFF" ? "q" : "out", direction: "output", offset: { x: PORT_OUT, y: 0 } });
    }
    return pins;
  }
  const components = definition?.netlist.components ?? [];
  return (["INPUT", "OUTPUT"] as const).flatMap((type, side) => {
    const column = new Map<string, true | undefined>();
    for (const child of components) if (child.type === type) column.set(child.id, undefined);
    // Keep a labeled endpoint for each stale wire, even when the definition is missing entirely.
    for (const wire of wires ?? []) {
      const { component, pin } = side === 0 ? wire.to : wire.from;
      if (component === part.id && !column.has(pin)) column.set(pin, true);
    }
    return [...column].map(([id, unavailable], index): PinDescriptor => ({
      id, direction: side === 0 ? "input" : "output", unavailable,
      offset: { x: side * SUBCIRCUIT_WIDTH, y: index * SUBCIRCUIT_ROW },
    }));
  });
}

export function definitionOf(part: AuthoringComponent, definitions: Definitions) {
  return part.type === "SUBCIRCUIT" && Object.hasOwn(definitions, part.circuitId) ? definitions[part.circuitId] : undefined;
}
