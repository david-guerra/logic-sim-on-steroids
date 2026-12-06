import type { Circuit, Component, Signals } from "../../engine/types";
import { drawPart, paintSignal, pinY, PORT_OUT, svg, type Point } from "./circuit-svg";
import { isOutputPin, pinKey, pinsOf, wireKey, type PinRef } from "./circuit-edits";

/** Canvas units match CSS pixels, so overlays can be positioned with canvas coordinates. */
const MIN_WIDTH = 960;
const MIN_HEIGHT = 480;

/** Where a component's body center sits relative to its origin (its first input pin). */
export const BODY_CENTER = { x: 54, y: 0 };

/** The top edge of a component's drag handle, which also covers its ID label. */
export const HANDLE_TOP = -43;

/** The canvas position of a pin on a component placed at `origin`. */
export function pinPoint(part: Component, origin: Point, pin: string): Point {
  return isOutputPin(pin) ? { x: origin.x + PORT_OUT, y: origin.y } : { x: origin.x, y: origin.y + pinY(part, pin) };
}

/** A pin a pending wire could end on, with the engine's reason for rejecting it, or null when it is valid. */
export interface WireTarget {
  pin: PinRef;
  reason: string | null;
}

/** A wire being drawn from its anchor pin. Targets are keyed by pin key. */
export interface PendingWire {
  anchor: PinRef;
  end: Point;
  targets: Map<string, WireTarget>;
  snapped?: WireTarget;
}

/** Resizes the canvas to fill its viewport and to contain every component. */
export function fitCanvas(root: SVGSVGElement, viewport: HTMLElement, positions: Map<string, Point>) {
  let right = MIN_WIDTH;
  let bottom = MIN_HEIGHT;
  for (const { x, y } of positions.values()) {
    right = Math.max(right, x + 180);
    bottom = Math.max(bottom, y + 90);
  }
  const width = Math.max(viewport.clientWidth, right);
  const height = Math.max(viewport.clientHeight, bottom);
  root.setAttribute("viewBox", `0 0 ${width} ${height}`);
  root.style.width = `${width}px`;
  root.style.height = `${height}px`;
}

export function mountEditorCanvas(root: SVGSVGElement, circuit: Circuit, positions: Map<string, Point>) {
  const wires = svg("g", { class: "editor-wires" });
  const symbols = svg("g", { class: "editor-symbols" });
  const overlay = svg("g", { class: "editor-overlay" });
  root.replaceChildren(wires, symbols, overlay);
  const components = new Map(circuit.components.map((part) => [part.id, part]));
  const parts = circuit.components.map((part) => {
    const { group, value } = drawPart(symbols, part, positions.get(part.id)!);
    const handle = svg("rect", {
      class: "component-handle", x: 8, y: HANDLE_TOP, width: 93, height: 88, rx: 6,
      tabindex: 0, role: "button", "aria-label": `${part.id} (${part.type})`, "aria-pressed": "false",
    });
    group.append(handle);
    let toggle: SVGGElement | undefined;
    if (part.type === "INPUT") {
      // The switch sits above the drag handle. A press that moves still drags the input.
      toggle = svg("g", {
        class: "input-switch", role: "switch", tabindex: 0, "aria-checked": "false",
        "aria-label": `Toggle ${part.id}`, "aria-keyshortcuts": "Space T",
      });
      toggle.append(
        svg("title", {}, `Toggle ${part.id}`),
        svg("rect", { class: "switch-track", x: 46, y: -10, width: 42, height: 20, rx: 10 }),
        svg("circle", { class: "switch-knob", cx: 67, cy: 0, r: 6 }),
      );
      value.setAttribute("x", "27");
      group.append(toggle);
    }
    for (const pin of pinsOf(part.type)) {
      const { x, y } = pinPoint(part, { x: 0, y: 0 }, pin);
      const port = svg("circle", {
        class: "editor-pin", "data-pin": pin, cx: x, cy: y, r: 5,
        tabindex: 0, role: "button", "aria-pressed": "false",
        "aria-label": `${part.id}.${pin} ${isOutputPin(pin) ? "output" : "input"} pin`,
      });
      port.append(svg("title", {}, `${part.id}.${pin}`));
      group.append(port);
    }
    return { id: part.id, group, value, toggle, pins: group.querySelectorAll<SVGCircleElement>(".editor-pin") };
  });
  const routes = circuit.wires.map((wire) => {
    const { from } = wire;
    const label = `${from.component}.${from.pin} → ${wireKey(wire)}`;
    const group = svg("g", {
      "data-wire-to": wireKey(wire), tabindex: 0, role: "button", "aria-pressed": "false",
    });
    const title = svg("title", {}, label);
    const line = svg("path", { class: "wire-line" });
    const hit = svg("path", { class: "wire-hit" });
    group.append(title, line, hit);
    wires.append(group);
    return { wire, group, line, hit, title, label };
  });
  const marker = svg("g", { class: "placement-marker" });
  marker.append(svg("path", { d: "M -7,0 H 7 M 0,-7 V 7" }));
  marker.style.display = "none";
  const pending = svg("path", { class: "pending-wire" });
  overlay.append(marker);

  function drawPositions(changed?: string) {
    for (const { id, group } of parts) {
      if (changed !== undefined && changed !== id) continue;
      const { x, y } = positions.get(id)!;
      group.setAttribute("transform", `translate(${x},${y})`);
    }
    for (const { wire: { from, to }, line, hit } of routes) {
      if (changed !== undefined && changed !== from.component && changed !== to.component) continue;
      const source = positions.get(from.component)!;
      const target = positions.get(to.component)!;
      const d = wirePath({ x: source.x + PORT_OUT, y: source.y },
        { x: target.x, y: target.y + pinY(components.get(to.component)!, to.pin) });
      line.setAttribute("d", d);
      hit.setAttribute("d", d);
    }
  }
  drawPositions();
  return {
    drawPositions,
    /** Marks where the picker will place a component, or hides the mark. */
    markPlacement(point?: Point) {
      marker.style.display = point ? "" : "none";
      if (point) marker.setAttribute("transform", `translate(${point.x},${point.y})`);
    },
    /** Draws the wire being connected and marks the pins it can reach, or clears both. */
    drawPendingWire(wire?: PendingWire) {
      for (const { id, pins } of parts) {
        for (const port of pins) {
          const key = pinKey({ component: id, pin: port.dataset.pin! });
          const target = wire?.targets.get(key);
          if (target) port.dataset.target = target.reason === null ? "compatible" : "blocked";
          else port.removeAttribute("data-target");
          port.toggleAttribute("data-anchor", wire !== undefined && key === pinKey(wire.anchor));
          if (target && target === wire?.snapped) port.dataset.snapped = "true";
          else port.removeAttribute("data-snapped");
        }
      }
      root.toggleAttribute("data-wiring", wire !== undefined);
      if (!wire) {
        pending.remove();
        return;
      }
      const { anchor, end, snapped } = wire;
      const locate = ({ component, pin }: PinRef) => pinPoint(components.get(component)!, positions.get(component)!, pin);
      const start = locate(anchor);
      // A valid target pulls the wire onto its pin. A rejected one leaves the wire on the pointer.
      const tip = snapped?.reason === null ? locate(snapped.pin) : end;
      pending.setAttribute("d", isOutputPin(anchor.pin) ? wirePath(start, tip) : wirePath(tip, start));
      overlay.append(pending);
    },
    paint(signals: Signals) {
      for (const { id, value, toggle } of parts) {
        paintSignal(value, signals[id]);
        if (!toggle) continue;
        toggle.setAttribute("data-level", String(signals[id]));
        toggle.setAttribute("aria-checked", signals[id] === "X" ? "mixed" : String(signals[id] === 1));
      }
      for (const { wire, group, title, label } of routes) {
        const signal = signals[wire.from.component];
        group.setAttribute("data-level", String(signal));
        group.setAttribute("aria-label", `${label}, signal ${signal}`);
        title.textContent = `${label}, signal ${signal}`;
      }
    },
  };
}

function wirePath(start: Point, end: Point) {
  const bend = Math.max(32, (end.x - start.x) / 2);
  return `M ${start.x},${start.y} C ${start.x + bend},${start.y} ${end.x - bend},${end.y} ${end.x},${end.y}`;
}
