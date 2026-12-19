import type { AuthoringComponent, AuthoringWire } from "../../../../engine/types";
import type { CircuitDefinition } from "../../../../server/src/companion-protocol";
import type { Point } from "../../circuit-pins";
import { PINS, PORT_OUT } from "../../circuit-pins";
import { findComponent, type Draft, type PinRef } from "./circuit-edits";
import type { Selection } from "./selection";
import { definitionOf, pinsFor, SUBCIRCUIT_WIDTH, validBusWidth, type Definitions, type PinDescriptor } from "./subcircuit-pins";

export type { Point };

/** The canvas's size in canvas units. */
export interface Size { width: number; height: number }

/** The smallest canvas, before components or the viewport make it larger. */
export const MIN_CANVAS: Size = { width: 960, height: 480 };

/** Where a component's body center sits relative to its origin (its first input pin). */
export function bodyCenterX(type: AuthoringComponent["type"]) {
  return type === "SUBCIRCUIT" ? SUBCIRCUIT_WIDTH / 2 : 54;
}

/** The top edge of a component's drag handle, which also covers its ID label. */
export const HANDLE_TOP = -43;

/** A paused draft still needs drawable components and primitive endpoints. */
export function canDrawDraft({ netlist: { components, wires }, positions }: Draft): boolean {
  const parts = new Map(components.map((part) => [part.id, part]));
  if (parts.size !== components.length || components.some((part) => !positions.has(part.id)
    || ("width" in part && !validBusWidth(part.width))
    || (part.type !== "SUBCIRCUIT" && part.type !== "LOW" && !Object.hasOwn(PINS, part.type)
      && part.type !== "SPLIT" && part.type !== "JOIN"))) return false;
  const drawable = ({ component, pin }: PinRef, direction: PinDescriptor["direction"]) => {
    const part = parts.get(component);
    return part && (part.type === "SUBCIRCUIT"
      || pinsFor(part).some((descriptor) => descriptor.id === pin && descriptor.direction === direction));
  };
  return wires.every(({ from, to }) => drawable(from, "output") && drawable(to, "input"));
}

/** Where a pin of a component in the draft sits on the canvas. */
export function pinLocation(
  draft: Draft, definitions: Definitions, { component, pin }: PinRef, direction?: PinDescriptor["direction"],
): Point {
  const part = findComponent(draft, component)!;
  const { offset } = pinsFor(part, definitionOf(part, definitions), direction && draft.netlist.wires)
    .find((descriptor) => descriptor.id === pin && (!direction || descriptor.direction === direction))!;
  const { x, y } = draft.positions.get(component)!;
  return { x: x + offset.x, y: y + offset.y };
}

/** The pin nearest a canvas point, within a distance in canvas units, so a finger beside a pin still reaches it. */
export function pinNear(draft: Draft, definitions: Definitions, point: Point, reach: number): PinRef | undefined {
  let nearest: PinRef | undefined;
  let distance = reach;
  for (const part of draft.netlist.components) {
    const at = draft.positions.get(part.id);
    if (!at) continue;
    for (const { id: pin, offset, unavailable } of pinsFor(part, definitionOf(part, definitions), draft.netlist.wires)) {
      const away = Math.hypot(at.x + offset.x - point.x, at.y + offset.y - point.y);
      if (unavailable || away > distance) continue;
      nearest = { component: part.id, pin };
      distance = away;
    }
  }
  return nearest;
}

/** The top-left limit for a component's origin, which keeps its body and label inside the canvas. */
const ORIGIN_MIN: Point = { x: 12, y: 48 };

/** Keeps a component's origin far enough inside the canvas for its body and label to show. */
export function clampPosition({ x, y }: Point): Point {
  return { x: Math.max(ORIGIN_MIN.x, x), y: Math.max(ORIGIN_MIN.y, y) };
}

/**
 * Limits a move shared by several components so that each stays inside the canvas. The group keeps its shape: at the
 * edge it stops, instead of the components bunching up.
 */
export function clampOffset(origins: Iterable<Point>, offset: Point): Point {
  let { x, y } = offset;
  for (const origin of origins) {
    x = Math.max(x, ORIGIN_MIN.x - origin.x);
    y = Math.max(y, ORIGIN_MIN.y - origin.y);
  }
  return { x, y };
}

/**
 * The area a component covers, relative to its origin: from its input pins to its output pins, and from its ID label
 * to the bottom of its body. It matches the drag handle, widened to the pins.
 */
export function footprint(part: AuthoringComponent, definition?: CircuitDefinition, wires?: AuthoringWire[]): Point & Size {
  const primitive = part.type !== "SUBCIRCUIT" && part.type !== "LOW" && !("width" in part);
  const rows = primitive ? [] : pinsFor(part, definition, wires).map(({ offset }) => offset.y);
  const bottom = primitive ? 45 : Math.max(0, ...rows) + 15;
  return { x: 0, y: HANDLE_TOP, width: part.type === "SUBCIRCUIT" ? SUBCIRCUIT_WIDTH : PORT_OUT, height: bottom - HANDLE_TOP };
}

/** Where a component's footprint sits on the canvas. */
export function placedFootprint(draft: Draft, definitions: Definitions, id: string): Point & Size {
  const part = findComponent(draft, id)!;
  const box = footprint(part, definitionOf(part, definitions), draft.netlist.wires);
  const { x, y } = draft.positions.get(id)!;
  return { ...box, x: x + box.x, y: y + box.y };
}

/** The smallest box around several boxes. */
export function boxAround(boxes: Iterable<Point & Size>): Point & Size {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { x, y, width, height } of boxes) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + width);
    bottom = Math.max(bottom, y + height);
  }
  return left === Infinity ? { x: 0, y: 0, width: 0, height: 0 } : { x: left, y: top, width: right - left, height: bottom - top };
}

/** The components whose footprints meet a box on the canvas, in netlist order. */
export function componentsInBox(draft: Draft, definitions: Definitions, box: Point & Size): string[] {
  return draft.netlist.components.filter(({ id }) => {
    const area = placedFootprint(draft, definitions, id);
    return area.x <= box.x + box.width && box.x <= area.x + area.width
      && area.y <= box.y + box.height && box.y <= area.y + area.height;
  }).map(({ id }) => id);
}

export function placementOrigin(type: AuthoringComponent["type"], at: Point) {
  return clampPosition({ x: at.x - bodyCenterX(type), y: at.y });
}

/** The quick picker and library symbols share the same minimum placement center. */
export function placementCenter(point: Point): Point {
  const origin = placementOrigin("INPUT", point);
  return { x: origin.x + bodyCenterX("INPUT"), y: origin.y };
}

/** The canvas size that fills a viewport and contains every component. */
export function canvasSize(draft: Draft, definitions: Definitions, viewport: Size, paused: boolean): Size {
  let right = MIN_CANVAS.width;
  let bottom = MIN_CANVAS.height;
  for (const part of draft.netlist.components) {
    const { x, y } = draft.positions.get(part.id)!;
    const pins = part.type === "SUBCIRCUIT" || part.type === "SPLIT" || part.type === "JOIN"
      ? pinsFor(part, definitionOf(part, definitions), paused ? draft.netlist.wires : undefined) : [];
    right = Math.max(right, x + (part.type === "SUBCIRCUIT" ? SUBCIRCUIT_WIDTH + 72 : 180));
    bottom = Math.max(bottom, y + 90, ...pins.map(({ offset }) => y + offset.y + 48));
  }
  return { width: Math.max(viewport.width, right), height: Math.max(viewport.height, bottom) };
}

/**
 * The cubic Bézier curve a wire follows from an output pin to an input pin: its start, two control points, and end.
 * It leaves and enters the pins horizontally.
 */
export function wireCurve(start: Point, end: Point): [Point, Point, Point, Point] {
  const reach = Math.max(32, (end.x - start.x) / 2);
  return [start, { x: start.x + reach, y: start.y }, { x: end.x - reach, y: end.y }, end];
}

/** The middle of a wire's curve. The curve is symmetric about this point, so it also halves the wire's length. */
export function wireMidpoint(start: Point, end: Point): Point {
  const [p0, p1, p2, p3] = wireCurve(start, end);
  return { x: (p0.x + 3 * p1.x + 3 * p2.x + p3.x) / 8, y: (p0.y + 3 * p1.y + 3 * p2.y + p3.y) / 8 };
}

/**
 * Where a selection sits: where the component's first pin row crosses its handle, halfway along the wire, or the
 * middle of several components.
 */
export function selectionPoint(draft: Draft, definitions: Definitions, selection: Selection | undefined): Point | undefined {
  if (selection?.kind === "wire") {
    const { from, to } = selection.wire;
    return wireMidpoint(pinLocation(draft, definitions, from, "output"), pinLocation(draft, definitions, to, "input"));
  }
  if (selection?.kind === "components") {
    const { x, y, width, height } = boxAround(selection.ids.filter((id) => findComponent(draft, id))
      .map((id) => placedFootprint(draft, definitions, id)));
    return width ? { x: x + width / 2, y: y + height / 2 } : undefined;
  }
  const part = selection && findComponent(draft, selection.id);
  const at = part && draft.positions.get(part.id);
  return at && { x: at.x + bodyCenterX(part.type), y: at.y };
}
