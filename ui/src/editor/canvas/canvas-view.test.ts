import { afterEach, describe, expect, test, vi } from "vitest";
import type { CircuitRenderer } from "../renderer/circuit-renderer";
import { CanvasView } from "./canvas-view";
import { fitFraming, type Framing } from "./framing";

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

/**
 * A scrolling canvas viewport as a browser lays it out. Scroll offsets snap to whole pixels, and a change of offset,
 * from a script or from the user, reaches listeners as a `scroll` event only when the browser next delivers events.
 */
class FakeViewport extends EventTarget {
  scrollLeft = 0;
  scrollTop = 0;
  private scrolled = false;
  constructor(public clientWidth: number, public clientHeight: number, private top = 0) { super(); }
  getBoundingClientRect() {
    return { top: this.top, left: 0, width: this.clientWidth, height: this.clientHeight, right: this.clientWidth, bottom: this.top + this.clientHeight };
  }
  scrollTo(x: number, y: number) { this.scrollToPixels(x, y); }
  scrollBy(x: number, y: number) { this.scrollToPixels(this.scrollLeft + x, this.scrollTop + y); }
  /** A trackpad or scrollbar moving the view without going through the editor. */
  userScroll(x: number, y: number) { this.scrollToPixels(this.scrollLeft + x, this.scrollTop + y); }
  private scrollToPixels(x: number, y: number) {
    const left = Math.round(Math.max(0, x));
    const top = Math.round(Math.max(0, y));
    if (left === this.scrollLeft && top === this.scrollTop) return;
    this.scrollLeft = left;
    this.scrollTop = top;
    this.scrolled = true;
  }
  /** Delivers the pending scroll event, as the browser does before the next frame. */
  deliverScroll() {
    if (!this.scrolled) return;
    this.scrolled = false;
    this.dispatchEvent(new Event("scroll"));
  }
}

/** A half adder's drawn bounds, as the SVG renderer reports them. */
const halfAdder = { x: 40, y: 100, width: 600, height: 250 };
/** The editor's controls floating over the top and bottom of a wide canvas. */
const floatingControls = { top: 52, bottom: 96 };

/** The drawn bounds of a sheet with nothing on it. */
const emptySheet = { x: 0, y: 0, width: 0, height: 0 };

function attachedView(width: number, height: number, drawn: { bounds: typeof halfAdder } = { bounds: halfAdder }) {
  const observers: (() => void)[] = [];
  vi.stubGlobal("ResizeObserver", class {
    constructor(private readonly callback: () => void) { observers.push(() => this.callback()); }
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const viewport = new FakeViewport(width, height);
  const element = Object.assign(new EventTarget(), { toggleAttribute() { return false; } });
  const renderer = { element, contentBounds: () => drawn.bounds, setView() {} } as unknown as CircuitRenderer;
  const view = new CanvasView({ current: viewport as unknown as HTMLElement });
  view.cover(floatingControls);
  view.attach(viewport as unknown as HTMLElement, renderer, () => undefined);
  viewport.deliverScroll();
  /** The canvas changes size, as when a panel opens or the window or phone turns, and the browser reports it. */
  const resize = (nextWidth: number, nextHeight = viewport.clientHeight) => {
    viewport.clientWidth = nextWidth;
    viewport.clientHeight = nextHeight;
    for (const notify of observers) notify();
    viewport.deliverScroll();
  };
  /** What pressing Fit would show at the current size. It leaves the view fitted, as pressing Fit does. */
  const fitNow = () => {
    view.restore();
    viewport.deliverScroll();
    return view.capture();
  };
  return { view, viewport, resize, fitNow };
}

/** Where drawn bounds appear on screen, relative to the viewport's top left corner. */
function onScreen(view: CanvasView, viewport: FakeViewport, bounds: typeof halfAdder) {
  const from = view.toSurface({ x: bounds.x, y: bounds.y });
  const to = view.toSurface({ x: bounds.x + bounds.width, y: bounds.y + bounds.height });
  return { left: from.x - viewport.scrollLeft, top: from.y - viewport.scrollTop, right: to.x - viewport.scrollLeft, bottom: to.y - viewport.scrollTop };
}

/** The bounds show whole in the clear space between the controls floating over the view. */
function expectInClearView(view: CanvasView, viewport: FakeViewport, bounds: typeof halfAdder) {
  const shown = onScreen(view, viewport, bounds);
  expect(shown.left).toBeGreaterThanOrEqual(0);
  expect(shown.right).toBeLessThanOrEqual(viewport.clientWidth);
  expect(shown.top).toBeGreaterThanOrEqual(floatingControls.top);
  expect(shown.bottom).toBeLessThanOrEqual(viewport.clientHeight - floatingControls.bottom);
}

/** Two framings show the same view when the zoom matches and the middle differs by under a screen pixel. */
function expectSameView(actual: Framing, expected: Framing) {
  expect(actual.scale).toBeCloseTo(expected.scale, 3);
  expect(Math.abs(actual.center.x - expected.center.x) * expected.scale).toBeLessThan(1);
  expect(Math.abs(actual.center.y - expected.center.y) * expected.scale).toBeLessThan(1);
}

describe("refitting when the canvas changes size", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("opening Signals beside the library narrows a fitted half adder, which refits so no part is clipped", () => {
    const { view, resize, fitNow } = attachedView(1000, 700);
    const opened = view.capture();
    resize(754);
    const narrowed = view.capture();
    expect(narrowed.scale).toBeLessThan(opened.scale);
    expectSameView(narrowed, fitNow());
  });

  test("a half adder fitted on a phone refits when the window widens to a desktop", () => {
    const { view, resize, fitNow } = attachedView(390, 700);
    const phone = view.capture();
    resize(1280, 866);
    const desktop = view.capture();
    expect(desktop.scale).toBeGreaterThan(phone.scale);
    expectSameView(desktop, fitNow());
  });

  test("a fitted view keeps refitting through successive resizes, since its own refit is not a pan", () => {
    const { view, resize, fitNow } = attachedView(390, 700);
    resize(800);
    resize(1280, 866);
    expectSameView(view.capture(), fitNow());
    resize(600, 500);
    expectSameView(view.capture(), fitNow());
  });

  test("pressing Fit after zooming makes the view fitted again, so the next resize refits", () => {
    const { view, viewport, resize, fitNow } = attachedView(1000, 700);
    view.zoom(0.8);
    viewport.deliverScroll();
    fitNow();
    resize(754);
    expectSameView(view.capture(), fitNow());
  });

  test("a resize after the zoom buttons keeps the chosen zoom", () => {
    const { view, viewport, resize } = attachedView(1000, 700);
    view.zoom(1.2);
    viewport.deliverScroll();
    resize(754);
    expect(view.capture().scale).toBeCloseTo(1.2, 5);
  });

  test("a resize after Reset zoom to 100% keeps 100%", () => {
    const { view, viewport, resize } = attachedView(390, 700);
    view.zoom(1);
    viewport.deliverScroll();
    resize(1280, 866);
    expect(view.capture().scale).toBeCloseTo(1, 5);
  });

  test("a resize after dragging the view with the Hand tool keeps the zoom and the panned-to middle", () => {
    const { view, viewport, resize } = attachedView(1000, 700);
    const fitted = view.capture();
    view.panBy(120, 40);
    viewport.deliverScroll();
    const panned = view.capture();
    resize(754);
    const after = view.capture();
    expect(after.scale).toBeCloseTo(fitted.scale, 5);
    expectSameView(after, panned);
  });

  test("a resize after scrolling with a trackpad keeps the zoom and the scrolled-to middle", () => {
    const { view, viewport, resize } = attachedView(390, 700);
    const fitted = view.capture();
    viewport.userScroll(0, 60);
    viewport.deliverScroll();
    const scrolled = view.capture();
    resize(1280, 866);
    const after = view.capture();
    expect(after.scale).toBeCloseTo(fitted.scale, 5);
    expectSameView(after, scrolled);
  });

  test("a resize after a two-finger pinch keeps the pinched zoom", () => {
    const { view, viewport, resize } = attachedView(390, 700);
    view.followFingers({ scrollBy: { x: 0, y: 0 }, zoom: 1.5, anchor: { x: 195, y: 350 } });
    viewport.deliverScroll();
    const pinched = view.capture();
    resize(1280, 866);
    expect(view.capture().scale).toBeCloseTo(pinched.scale, 5);
  });

  test("a part placed on an empty sheet stays at 100% when a panel opens or closes", () => {
    // A blank circuit opens at 100% with its origin in view. That is not a fit the next resize should redo.
    const drawn = { bounds: emptySheet };
    const { view, resize } = attachedView(1000, 700, drawn);
    expect(view.capture().scale).toBe(1);
    drawn.bounds = { x: 200, y: 140, width: 100, height: 60 };
    resize(754);
    expect(view.capture().scale).toBe(1);
    resize(1000);
    expect(view.capture().scale).toBe(1);
  });

  test("parts placed near the origin of a new circuit stay in view at 100% when the library opens", () => {
    // The library narrows the canvas by about 246 px. Keeping the middle would hide the 123 px at the left, and the
    // parts there with them, until the author pressed Fit.
    const drawn = { bounds: emptySheet };
    const { view, viewport, resize } = attachedView(1000, 700, drawn);
    const nearOrigin = { x: 20, y: 40, width: 100, height: 60 };
    drawn.bounds = nearOrigin;
    resize(754);
    expectInClearView(view, viewport, nearOrigin);
    expect(view.capture().scale).toBe(1);
  });

  test("a blank sheet the author panned keeps the panned-to middle when the library opens", () => {
    const drawn = { bounds: emptySheet };
    const { view, viewport, resize } = attachedView(1000, 700, drawn);
    view.panBy(120, 40);
    viewport.deliverScroll();
    const panned = view.capture();
    drawn.bounds = { x: 20, y: 40, width: 100, height: 60 };
    resize(754);
    expectSameView(view.capture(), panned);
  });

  test("a blank sheet the author scrolled with a trackpad keeps the scrolled-to middle when the library opens", () => {
    const drawn = { bounds: emptySheet };
    const { view, viewport, resize } = attachedView(1000, 700, drawn);
    viewport.userScroll(-80, 60);
    viewport.deliverScroll();
    const scrolled = view.capture();
    drawn.bounds = { x: 400, y: 300, width: 100, height: 60 };
    resize(754);
    expectSameView(view.capture(), scrolled);
  });

  test("a blank sheet the author zoomed keeps the chosen zoom and middle when the library opens", () => {
    const drawn = { bounds: emptySheet };
    const { view, viewport, resize } = attachedView(1000, 700, drawn);
    view.zoom(1.5);
    viewport.deliverScroll();
    const zoomed = view.capture();
    drawn.bounds = { x: 20, y: 40, width: 100, height: 60 };
    resize(754);
    expect(view.capture().scale).toBeCloseTo(1.5, 5);
    expectSameView(view.capture(), zoomed);
  });

  test("a blank sheet the author pinched keeps the pinched zoom when the window widens", () => {
    const drawn = { bounds: emptySheet };
    const { view, viewport, resize } = attachedView(390, 700, drawn);
    view.followFingers({ scrollBy: { x: 0, y: 0 }, zoom: 0.7, anchor: { x: 195, y: 350 } });
    viewport.deliverScroll();
    const pinched = view.capture();
    drawn.bounds = { x: 20, y: 40, width: 100, height: 60 };
    resize(1280, 866);
    expect(view.capture().scale).toBeCloseTo(pinched.scale, 5);
  });

  test("parts placed on a new circuit that outgrow the view zoom out to fit a resize, and never zoom back in", () => {
    const drawn = { bounds: emptySheet };
    const { view, viewport, resize } = attachedView(1000, 700, drawn);
    const wide = { x: 0, y: 0, width: 1600, height: 900 };
    drawn.bounds = wide;
    resize(754);
    const narrowed = view.capture();
    expect(narrowed.scale).toBeLessThan(1);
    expectSameView(narrowed, fitFraming(wide, { width: 754, height: 700 }, floatingControls));
    expectInClearView(view, viewport, wide);

    // Closing the library leaves room for a larger fit, but the view keeps the zoom it had rather than zooming in.
    resize(1000);
    expect(view.capture().scale).toBeLessThanOrEqual(narrowed.scale + 1e-9);
    expectInClearView(view, viewport, wide);

    // It stays fitted, so a narrower canvas zooms out again to keep every part in view.
    resize(600);
    expect(view.capture().scale).toBeLessThan(narrowed.scale);
    expectSameView(view.capture(), fitFraming(wide, { width: 600, height: 700 }, floatingControls));
    expectInClearView(view, viewport, wide);
  });

  test("pressing Fit once the sheet has parts makes the view fitted again", () => {
    const drawn = { bounds: emptySheet };
    const { view, resize, fitNow } = attachedView(1000, 700, drawn);
    drawn.bounds = halfAdder;
    fitNow();
    resize(754);
    expectSameView(view.capture(), fitNow());
  });
});
