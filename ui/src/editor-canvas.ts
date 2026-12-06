import type { Circuit, Signals, Wire } from "../../engine/types";
import { drawPart, paintSignal, pinY, PINS, PORT_OUT, svg, type Point } from "./circuit-svg";

export function wireKey({ to }: Wire) {
  return `${to.component}.${to.pin}`;
}

export function mountEditorCanvas(root: SVGSVGElement, circuit: Circuit, positions: Map<string, Point>) {
  const wires = svg("g", { class: "editor-wires" });
  const symbols = svg("g", { class: "editor-symbols" });
  root.replaceChildren(wires, symbols);
  const components = new Map(circuit.components.map((part) => [part.id, part]));
  const parts = circuit.components.map((part) => {
    const { group, value } = drawPart(symbols, part, positions.get(part.id)!);
    const handle = svg("rect", {
      class: "component-handle", x: 8, y: -37, width: 93, height: 82, rx: 5,
      tabindex: 0, role: "button", "aria-label": `${part.id} (${part.type})`, "aria-pressed": "false",
    });
    group.append(handle);
    const inputs = PINS[part.type].map((pin) => ({ pin, x: 0, y: pinY(part, pin) }));
    const pins = part.type === "OUTPUT" ? inputs : [...inputs, { pin: "out", x: PORT_OUT, y: 0 }];
    for (const { pin, x, y } of pins) {
      const port = svg("circle", {
        class: "editor-pin", "data-pin": pin, cx: x, cy: y, r: 7,
        tabindex: 0, role: "button", "aria-label": `${part.id}.${pin} ${pin === "out" ? "output" : "input"} pin`,
      });
      if (pin === "out") port.setAttribute("aria-pressed", "false");
      port.append(svg("title", {}, `${part.id}.${pin}`));
      group.append(port);
    }
    return { id: part.id, group, value };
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
      const x1 = source.x + PORT_OUT;
      const y2 = target.y + pinY(components.get(to.component)!, to.pin);
      const bend = Math.max(32, (target.x - x1) / 2);
      const d = `M ${x1},${source.y} C ${x1 + bend},${source.y} ${target.x - bend},${y2} ${target.x},${y2}`;
      line.setAttribute("d", d);
      hit.setAttribute("d", d);
    }
  }
  drawPositions();
  return {
    drawPositions,
    paint(signals: Signals) {
      for (const { id, value } of parts) paintSignal(value, signals[id]);
      for (const { wire, group, title, label } of routes) {
        const signal = signals[wire.from.component];
        group.setAttribute("data-level", String(signal));
        group.setAttribute("aria-label", `${label}, signal ${signal}`);
        title.textContent = `${label}, signal ${signal}`;
      }
    },
  };
}
