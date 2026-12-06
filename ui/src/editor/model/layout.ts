import type { Component } from "../../../../engine/types";
import { PORT_OUT, pinY, type Point } from "../../circuit-pins";
import { findComponent, isOutputPin, type Draft, type PinRef } from "./circuit-edits";

export type { Point };

/** The canvas's size in canvas units. Canvas units match CSS pixels, so overlays can use canvas coordinates. */
export interface Size { width: number; height: number }

/** The smallest canvas, before components or the viewport make it larger. */
export const MIN_CANVAS: Size = { width: 960, height: 480 };

/** Where a component's body center sits relative to its origin (its first input pin). */
export const BODY_CENTER: Point = { x: 54, y: 0 };

/** The top edge of a component's drag handle, which also covers its ID label. */
export const HANDLE_TOP = -43;

/** The canvas position of a pin on a component placed at `origin`. */
export function pinPoint(part: Component, origin: Point, pin: string): Point {
  return isOutputPin(pin) ? { x: origin.x + PORT_OUT, y: origin.y } : { x: origin.x, y: origin.y + pinY(part, pin) };
}

/** Where a pin of a component in the draft sits on the canvas. The component must be in the draft. */
export function pinLocation(draft: Draft, { component, pin }: PinRef): Point {
  return pinPoint(findComponent(draft, component)!, draft.positions.get(component)!, pin);
}

/** Keeps a component's origin far enough inside the canvas for its body and label to show. */
export function clampPosition({ x, y }: Point, { width, height }: Size): Point {
  return { x: Math.max(12, Math.min(x, width - 120)), y: Math.max(48, Math.min(y, height - 48)) };
}

/** The canvas size that fills a viewport and contains every component. */
export function canvasSize(positions: Iterable<Point>, viewport: Size): Size {
  let right = MIN_CANVAS.width;
  let bottom = MIN_CANVAS.height;
  for (const { x, y } of positions) {
    right = Math.max(right, x + 180);
    bottom = Math.max(bottom, y + 90);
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
