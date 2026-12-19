import { describe, expect, test } from "vitest";
import { CanvasView } from "./canvas-view";

describe("the Hand tool", () => {
  test("holding Space pans for the hold without turning the Hand tool on", () => {
    const view = new CanvasView({ current: null });
    view.holdPan(true);
    expect(view.pans()).toBe(true);
    expect(view.isHand()).toBe(false);
    view.holdPan(false);
    expect(view.pans()).toBe(false);
  });

  test("releasing Space keeps the Hand tool that was already on", () => {
    const view = new CanvasView({ current: null });
    view.setHand(true);
    view.holdPan(true);
    view.holdPan(false);
    expect(view.pans()).toBe(true);
    expect(view.isHand()).toBe(true);
  });

  test("turning the Hand tool off during a hold still pans until Space is released", () => {
    const view = new CanvasView({ current: null });
    view.holdPan(true);
    view.setHand(true);
    view.setHand(false);
    expect(view.pans()).toBe(true);
    view.holdPan(false);
    expect(view.pans()).toBe(false);
  });

  test("panels hear each change of pan mode once", () => {
    const view = new CanvasView({ current: null });
    let changes = 0;
    view.subscribe(() => changes++);
    view.holdPan(true);
    view.holdPan(true);
    view.setHand(true);
    view.setHand(true);
    expect(changes).toBe(2);
  });
});
