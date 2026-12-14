import type { Point, Size } from "../model/layout";
import type { CircuitRenderer } from "../renderer/circuit-renderer";

export interface Framing { center: Point; scale: number }

/** Native scrolling handles focus and clipping. Leave room around the sheet to center edge pins. */
export class CanvasView {
  private renderer?: CircuitRenderer;
  constructor(private readonly host: { current: HTMLElement | null }) {}
  private get viewport() { return this.host.current; }
  private listeners = new Set<() => void>();
  private size: Size = { width: 0, height: 0 };
  private extent: Size = { width: 0, height: 0 };
  private scale = 1;
  private hand = false;
  isHand = () => this.hand;
  setHand(hand: boolean) {
    this.hand = hand;
    this.renderer?.element.toggleAttribute("data-hand", hand);
    this.notify();
  }

  panBy(x: number, y: number) {
    this.viewport?.scrollBy(x, y);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  zoomLevel = () => this.scale;
  private notify = () => this.listeners.forEach(listener => listener());

  attach(viewport: HTMLElement, renderer: CircuitRenderer) {
    this.renderer = renderer;
    this.restore();
    let top = viewport.getBoundingClientRect().top;
    const observer = new ResizeObserver(() => {
      const framing = this.capture();
      const bounds = viewport.getBoundingClientRect();
      // When the outputs strip grows above the canvas, keep the circuit under the pointer.
      if (bounds.top !== top && Math.abs(bounds.bottom - top - this.size.height) < 1) {
        framing.center.y += (bounds.top - top) / (2 * framing.scale);
      }
      top = bounds.top;
      this.restore(framing);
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
    renderer.element.addEventListener("wheel", wheel as EventListener, { passive: false });
    viewport.addEventListener("scroll", this.notify);
    return () => {
      observer.disconnect();
      renderer.element.removeEventListener("wheel", wheel as EventListener);
      viewport.removeEventListener("scroll", this.notify);
      this.renderer = undefined;
    };
  }

  capture(): Framing {
    const { width, height } = this.size;
    return {
      center: this.toCircuit({ x: width / 2, y: height / 2 }),
      scale: this.scale,
    };
  }

  toCircuit({ x, y }: Point): Point {
    const { scrollLeft = 0, scrollTop = 0 } = this.viewport ?? {};
    return { x: (scrollLeft + x - this.size.width) / this.scale, y: (scrollTop + y - this.size.height) / this.scale };
  }

  toSurface = ({ x, y }: Point): Point => ({
    x: this.size.width + x * this.scale, y: this.size.height + y * this.scale,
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
    const { width, height } = this.size;
    this.renderer?.setView({
      x: width, y: height, scale: this.scale,
      width: 2 * width + this.extent.width * this.scale,
      height: 2 * height + this.extent.height * this.scale,
    });
  }

  restore(framing?: Framing) {
    const viewport = this.viewport;
    if (!viewport) return;
    this.size = { width: viewport.clientWidth, height: viewport.clientHeight };
    const { width, height } = this.size;
    if (!framing) {
      const box = this.renderer!.contentBounds();
      framing = box.width && box.height ? {
        center: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
        scale: Math.min(2, Math.max(1, width - 48) / box.width, Math.max(1, height - 48) / box.height),
      } : { center: { x: width / 2, y: height / 2 }, scale: 1 };
    }
    this.scale = framing.scale;
    this.draw();
    const at = this.toSurface(framing.center);
    viewport.scrollTo(at.x - width / 2, at.y - height / 2);
    this.notify();
  }

  zoom(scale: number, anchor?: Point) {
    const { width, height } = this.size;
    const at = anchor ?? { x: width / 2, y: height / 2 };
    const point = this.toCircuit(at);
    scale = Math.min(5, Math.max(Math.min(this.scale, 0.02), scale));
    this.restore({ scale, center: {
      x: point.x + (width / 2 - at.x) / scale,
      y: point.y + (height / 2 - at.y) / scale,
    } });
  }
}
