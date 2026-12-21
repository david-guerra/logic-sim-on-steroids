import type { Point, Size } from "../model/layout";
import type { CircuitRenderer } from "../renderer/circuit-renderer";
import { fitFraming, resizedFraming, type Covered, type Framing, type ViewportBox } from "./framing";
import type { ViewStep } from "./touch-gestures";

function measure(viewport: HTMLElement): ViewportBox {
  return { top: viewport.getBoundingClientRect().top, width: viewport.clientWidth, height: viewport.clientHeight };
}

const sameBox = (a: ViewportBox, b: ViewportBox) => a.top === b.top && a.width === b.width && a.height === b.height;

/**
 * Native scrolling handles focus and clipping. Leave room around the sheet to center edge pins. The view keeps its
 * framing between attachments and across viewport resizes, so the canvas mounting again or the window changing size
 * never resets the zoom. The framing is transient: it is never saved with a circuit and never enters edit history.
 */
export class CanvasView {
  private renderer?: CircuitRenderer;
  constructor(private readonly host: { current: HTMLElement | null }) {}
  private get viewport() { return this.host.current; }
  private listeners = new Set<() => void>();
  /** The viewport as the view last measured it. Scroll offsets and margins are laid out for this size. */
  private box: ViewportBox = { top: 0, width: 0, height: 0 };
  private extent: Size = { width: 0, height: 0 };
  private scale = 1;
  /** The framing last shown or scrolled to. Undefined until the first fit. */
  private framing?: Framing;
  /**
   * Whether the view still shows the last fit, with no pan or zoom since. A fit of the circuit refits on a resize. A
   * blank sheet's first view refits too once parts are placed, but never zooms in, so a first part stays at its size.
   */
  private fitted?: "content" | "blank";
  /** The scroll offsets the view last set, so its own scrolling is not taken for a pan. */
  private scrolledTo = { left: 0, top: 0 };
  /** Where the selection sits, which a resize keeps within reach. */
  private selection: () => Point | undefined = () => undefined;
  /** The parts of the view that floating controls cover, which a fit keeps the circuit clear of. */
  private covered: Covered = { top: 0, bottom: 0 };
  cover(covered: Covered) {
    this.covered = covered;
  }
  /** The Hand tool, which stays on until it is turned off. */
  private hand = false;
  /** Space held down, which pans only for as long as it is held. */
  private held = false;
  /** Whether the Hand tool is on. A held Space does not turn it on. */
  isHand = () => this.hand;
  /** Whether a press on the canvas pans the view, through the Hand tool or a held Space. */
  pans = () => this.hand || this.held;
  setHand(hand: boolean) {
    if (hand === this.hand) return;
    this.hand = hand;
    this.showPanMode();
  }
  holdPan(held: boolean) {
    if (held === this.held) return;
    this.held = held;
    this.showPanMode();
  }
  private showPanMode() {
    this.renderer?.element.toggleAttribute("data-hand", this.pans());
    this.notify();
  }

  panBy(x: number, y: number) {
    this.viewport?.scrollBy(x, y);
  }

  /** Moves the view with the fingers: scrolls by the step's offset, then zooms around its anchor. */
  followFingers({ scrollBy, zoom, anchor }: ViewStep) {
    this.panBy(scrollBy.x, scrollBy.y);
    const viewport = this.viewport;
    if (zoom === 1 || !viewport) return;
    const { left, top } = viewport.getBoundingClientRect();
    this.zoom(this.scale * zoom, { x: anchor.x - left, y: anchor.y - top });
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  zoomLevel = () => this.scale;
  private notify = () => this.listeners.forEach(listener => listener());

  /** Until the view handles a resize, the browser may have clamped the scroll offsets, so they misstate the framing. */
  private scrollMatchesFraming(viewport: HTMLElement) {
    return viewport.clientWidth === this.box.width && viewport.clientHeight === this.box.height;
  }

  /** Shows the canvas at the framing it last had, or fitted on the first attachment. */
  attach(viewport: HTMLElement, renderer: CircuitRenderer, selection: () => Point | undefined) {
    this.renderer = renderer;
    renderer.element.toggleAttribute("data-hand", this.pans());
    this.selection = selection;
    this.resized();
    const observer = new ResizeObserver(() => {
      const next = measure(viewport);
      // A hidden canvas keeps its framing until it shows again. A restore may already have measured the new size.
      if (next.width && next.height && !sameBox(next, this.box)) this.resized();
    });
    observer.observe(viewport);
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || !event.deltaY) return;
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
      this.zoom(this.scale * Math.exp(-Math.max(-0.5, Math.min(0.5, delta / 500))),
        { x: event.clientX - rect.left, y: event.clientY - rect.top });
    };
    const scroll = () => {
      if (this.scrollMatchesFraming(viewport)) {
        this.framing = this.framingFromScroll();
        if (viewport.scrollLeft !== this.scrolledTo.left || viewport.scrollTop !== this.scrolledTo.top) this.fitted = undefined;
      }
      this.notify();
    };
    renderer.element.addEventListener("wheel", wheel as EventListener, { passive: false });
    viewport.addEventListener("scroll", scroll);
    return () => {
      observer.disconnect();
      renderer.element.removeEventListener("wheel", wheel as EventListener);
      viewport.removeEventListener("scroll", scroll);
      this.renderer = undefined;
      this.selection = () => undefined;
    };
  }

  /** The circuit point in the middle of the view, the zoom, and the viewport, to show the same view later. */
  capture(): Framing {
    const viewport = this.viewport;
    const scrolled = viewport && this.renderer && this.scrollMatchesFraming(viewport);
    return scrolled || !this.framing ? this.framingFromScroll() : this.framing;
  }

  private framingFromScroll(): Framing {
    const { width, height } = this.box;
    return { center: this.toCircuit({ x: width / 2, y: height / 2 }), scale: this.scale, viewport: this.box };
  }

  toCircuit({ x, y }: Point): Point {
    const { scrollLeft = 0, scrollTop = 0 } = this.viewport ?? {};
    return { x: (scrollLeft + x - this.box.width) / this.scale, y: (scrollTop + y - this.box.height) / this.scale };
  }

  toSurface = ({ x, y }: Point): Point => ({
    x: this.box.width + x * this.scale, y: this.box.height + y * this.scale,
  });

  /** A keyboard placement or a click in the margin can put the marker beyond the visible area. */
  reveal(point: Point) {
    const viewport = this.viewport;
    if (!viewport) return;
    const { x, y } = this.toSurface(point);
    const shift = (offset: number, length: number) => offset < 0 || offset > length ? offset - length / 2 : 0;
    this.panBy(shift(x - viewport.scrollLeft, viewport.clientWidth), shift(y - viewport.scrollTop, viewport.clientHeight));
  }

  resizeSheet(extent: Size) {
    this.extent = extent;
    this.draw();
  }

  private draw() {
    const { width, height } = this.box;
    this.renderer?.setView({
      x: width, y: height, scale: this.scale,
      width: 2 * width + this.extent.width * this.scale,
      height: 2 * height + this.extent.height * this.scale,
    });
  }

  /**
   * Shows a framing, or fits the circuit without one. A framing taken in a viewport of another size, such as a parent
   * circuit's view after the window shrank, adapts as a resize would. A fit stays fitted until the author pans or zooms.
   */
  restore(framing?: Framing) {
    const viewport = this.viewport;
    if (!viewport) return;
    this.box = measure(viewport);
    // An empty sheet shows its origin rather than a fit, so a first placement there does not refit on a resize.
    const content = framing ? undefined : this.renderer!.contentBounds();
    this.fitted = !content ? undefined : content.width && content.height ? "content" : "blank";
    if (!framing) framing = fitFraming(content!, this.box, this.covered);
    else if (framing.viewport && !sameBox(framing.viewport, this.box)) {
      framing = resizedFraming(framing, framing.viewport, this.box, this.selection());
    }
    const { width, height } = this.box;
    this.framing = { center: framing.center, scale: framing.scale, viewport: this.box };
    this.scale = framing.scale;
    this.draw();
    const at = this.toSurface(framing.center);
    viewport.scrollTo(at.x - width / 2, at.y - height / 2);
    this.scrolledTo = { left: viewport.scrollLeft, top: viewport.scrollTop };
    this.notify();
  }

  /** Shows the view again at a new size: refitted while it is still fitted, else at the framing it had. */
  private resized() {
    if (this.fitted === "content") return this.restore();
    if (this.fitted !== "blank" || !this.viewport || !this.renderer) return this.restore(this.framing);
    const fit = fitFraming(this.renderer.contentBounds(), measure(this.viewport), this.covered);
    this.restore({ center: fit.center, scale: Math.min(fit.scale, this.scale) });
    this.fitted = "blank";
  }

  /** Fits the listed components, or the whole circuit, between the controls floating over the view. */
  fit(ids?: readonly string[]) {
    const viewport = this.viewport;
    if (!viewport || !this.renderer) return;
    if (!ids) return this.restore();
    this.restore(fitFraming(this.renderer.contentBounds(ids), measure(viewport), this.covered));
  }

  zoom(scale: number, anchor?: Point) {
    const { width, height } = this.box;
    const at = anchor ?? { x: width / 2, y: height / 2 };
    const point = this.toCircuit(at);
    scale = Math.min(5, Math.max(Math.min(this.scale, 0.02), scale));
    this.restore({ scale, center: {
      x: point.x + (width / 2 - at.x) / scale,
      y: point.y + (height / 2 - at.y) / scale,
    } });
  }
}
