import type { Circuit, Component, Kind, Wire } from "../../../../engine/types";
import { PINS, type Point } from "../../circuit-pins";

/** The component kinds the browser editor can place. */
export type EditorKind = "INPUT" | "XOR" | "AND" | "OUTPUT";

/** A browser draft: the netlist being edited and its layout, keyed by component ID. */
export interface Draft {
  netlist: Circuit;
  positions: Map<string, Point>;
}

/** A component pin, such as `xor.a` or `A.out`. */
export interface PinRef { component: string; pin: string }

export const pinKey = ({ component, pin }: PinRef) => `${component}.${pin}`;
export const isOutputPin = (pin: string) => pin === "out";

/** Identifies a wire by the input pin it drives, since each input pin accepts one driver. */
export function wireKey({ to }: Wire) {
  return pinKey(to);
}

/** The pins of an editor component: its input pins, then its output pin. */
export function pinsOf(type: Kind): string[] {
  const inputs: readonly string[] = PINS[type];
  return type === "OUTPUT" ? [...inputs] : [...inputs, "out"];
}

export function findComponent({ netlist }: Draft, id: string) {
  return netlist.components.find((part) => part.id === id);
}

/**
 * The wire drawn between two pins, running from the output end to the input end. Pins that point the same way
 * pass through unchanged so the engine rejects them with the same rule it applies to MCP edits.
 */
export function wireBetween(anchor: PinRef, target: PinRef): Wire {
  const [from, to] = isOutputPin(anchor.pin) ? [anchor, target] : [target, anchor];
  return { from: { ...from } as Wire["from"], to: { ...to } as Wire["to"] };
}

export function defaultId({ netlist }: Draft, kind: EditorKind) {
  const ids = new Set(netlist.components.map(({ id }) => id));
  if (kind === "INPUT") {
    const letter = [..."ABCDEFGH"].find((candidate) => !ids.has(candidate));
    if (letter) return letter;
  }
  const prefix = kind === "OUTPUT" ? "OUT" : kind === "INPUT" ? "IN" : kind;
  let suffix = 1;
  while (ids.has(`${prefix}${suffix}`)) suffix++;
  return `${prefix}${suffix}`;
}

export function addComponent({ netlist, positions }: Draft, part: Component, point: Point): Draft {
  return {
    netlist: { ...netlist, components: [...netlist.components, part] },
    positions: new Map(positions).set(part.id, point),
  };
}

/** Renames a component and every wire end that refers to it, keeping its position. */
export function renameComponent({ netlist, positions }: Draft, from: string, to: string): Draft {
  const rename = (id: string) => (id === from ? to : id);
  return {
    netlist: {
      components: netlist.components.map((part) => (part.id === from ? { ...part, id: to } : part)),
      wires: netlist.wires.map(({ from: source, to: target }) => ({
        from: { ...source, component: rename(source.component) },
        to: { ...target, component: rename(target.component) },
      })),
    },
    positions: new Map([...positions].map(([id, point]) => [rename(id), point])),
  };
}

/** Removes a component together with the wires attached to it. */
export function removeComponent({ netlist, positions }: Draft, id: string): Draft {
  const nextPositions = new Map(positions);
  nextPositions.delete(id);
  return {
    netlist: {
      components: netlist.components.filter((part) => part.id !== id),
      wires: netlist.wires.filter(({ from, to }) => from.component !== id && to.component !== id),
    },
    positions: nextPositions,
  };
}

export function connect({ netlist, positions }: Draft, wire: Wire): Draft {
  return { netlist: { ...netlist, wires: [...netlist.wires, wire] }, positions };
}

export function disconnect({ netlist, positions }: Draft, wire: Wire): Draft {
  const key = wireKey(wire);
  return { netlist: { ...netlist, wires: netlist.wires.filter((candidate) => wireKey(candidate) !== key) }, positions };
}
