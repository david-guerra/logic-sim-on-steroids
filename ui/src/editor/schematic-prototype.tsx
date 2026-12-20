import { useEffect, useState } from "react";
import { svg } from "../circuit-svg";
import { useEditor, useEditorView } from "./components/editor-context";
import { pinKey, wireKey } from "./model/circuit-edits";
import { pinLocation, type Point } from "./model/layout";
import { componentValue, type EditorState } from "./model/editor-model";

// A few hand-drawn tracks per example. Each list gives successive horizontal
// and vertical turns, ending with a vertical then horizontal run into the pin.
const tracks: Record<string, Record<string, number[]>> = {
  "Full adder": {
    "P.a": [328], "G.a": [328], "P.b": [296], "G.b": [296],
    "S.a": [496], "H.a": [496], "S.b": [532], "H.b": [532],
    "C.a": [704], "C.b": [704],
  },
  "Portrait adder": {
    "G.a": [164], "P.a": [164], "G.b": [143], "P.b": [143],
    "S.a": [305, 254, 145], "H.a": [305, 254, 145],
    "S.b": [166], "H.b": [166],
    "C.a": [305, 471, 165], "C.b": [324, 491, 145],
  },
  "Traffic light": {
    "Bit1.clk": [164], "Bit0.clk": [164], "Bit1.d": [721, 25, 187], "Bit0.d": [550, 540, 187],
    "NotBit1.in": [340], "NotBit0.in": [370], "NextBit0.a": [340], "NextBit0.b": [370],
    "Count1.in": [340], "Count0.in": [370, 420, 906],
    "IsGreen.a": [540], "IsGreen.b": [370, 215, 567],
    "IsYellow.a": [340, 280, 540], "IsYellow.b": [567],
    "IsRed.a": [721], "IsRed.b": [745], "Green.in": [721], "Yellow.in": [745],
  },
  // Relative to the clock in each repeated tile.
  "Dense sheet": {
    "Flip.clk": [121], "Flip.d": [431, -48, 141],
    "Xor.a": [121, 57, -22], "And.a": [121], "Or.a": [121, 57, 275],
    "Xor.b": [294, 78, -10], "And.b": [294, 78, 141], "Or.b": [294],
    "Join.bit0": [121, 57, 443], "Join.bit1": [294, 78, 455],
    "Join.bit2": [431], "Join.bit3": [121, 195, 467],
    "Join.bit4": [275, 179, 443], "Join.bit5": [431], "Invert.in": [294],
  },
};

export const iec: Record<string, string> = { AND: "&", NAND: "&", OR: "≥1", NOR: "≥1", XOR: "=1", NOT: "1" };

function drawSheet(root: SVGSVGElement, { draft, definitions }: EditorState, sample: string) {
  const { components, wires } = draft.netlist;
  const connected = new Set(wires.flatMap(w => [pinKey(w.from), wireKey(w)]));
  const symbols = root.querySelectorAll<SVGGElement>(".editor-symbols > g");
  symbols.forEach((g, i) => {
    const { id, type } = components[i];
    for (const pin of g.querySelectorAll<SVGCircleElement>(".editor-pin")) {
      pin.toggleAttribute("data-connected", connected.has(id + "." + pin.dataset.pin));
    }
    g.dataset.kind = type;
    if (!iec[type] || g.querySelector(".iec")) return;
    const block = svg("g", { class: "iec", "aria-hidden": "true" });
    const inverted = ["NAND", "NOR", "NOT"].includes(type);
    block.append(
      svg("path", { d: (type === "NOT" ? "M0 0H24" : "M0 -9H24 M0 9H24") + " M84 0H108" }),
      svg("rect", { x: 24, y: -21, width: 60, height: 42 }),
      svg("text", { x: 54, y: 5, "text-anchor": "middle" }, iec[type]),
    );
    if (inverted) block.append(svg("circle", { cx: 89, cy: 0, r: 5 }));
    g.insertBefore(block, g.querySelector(".component-handle"));
  });

  const nets = new Map<string, Point[][]>();
  root.querySelectorAll<SVGGElement>(".editor-wires > [data-wire-to]").forEach((group, i) => {
    const wire = wires[i];
    const start = pinLocation(draft, definitions, wire.from, "output");
    const end = pinLocation(draft, definitions, wire.to, "input");
    const source = pinKey(wire.from);
    group.dataset.source = source;
    const tile = sample === "Dense sheet" && wire.to.component.match(/\d+$/)?.[0];
    const origin = tile && draft.positions.get("Clock" + tile) || { x: 0, y: 0 };
    const key = tile ? wireKey(wire).replace(/\d+\./, ".") : wireKey(wire);
    const bends = tracks[sample][key]?.map((n, j) => n + (j % 2 ? origin.y : origin.x))
      ?? [(start.x + end.x) / 2];
    const points = [start];
    for (const [j, n] of [...bends, end.y, end.x].entries()) {
      const prev = points.at(-1)!;
      const next = j % 2 ? { ...prev, y: n } : { ...prev, x: n };
      if (next.x !== prev.x || next.y !== prev.y) points.push(next);
    }
    const d = "M" + points.map(p => p.x + "," + p.y).join(" L");
    const branches = nets.get(source) ?? [];
    branches.push(points);
    nets.set(source, branches);
    if (!group.querySelector(".gap")) group.querySelector(".wire-line")!.before(svg("path", { class: "gap" }));
    for (const path of group.querySelectorAll("path")) path.setAttribute("d", d);
  });

  // Dots belong only where routes from the same pin actually split.
  const layer = root.querySelector(".editor-wires")!;
  layer.querySelector(".junctions")?.remove();
  const dots = svg("g", { class: "junctions" });
  layer.append(dots);
  for (const [source, branches] of nets) {
    if (branches.length < 2) continue;
    const bends = branches.flatMap(points => points.slice(1, -1));
    for (const { x, y } of new Map(bends.map(p => [p.x + "," + p.y, p])).values()) {
      if (junctionAt(x, y, branches)) dots.append(svg("circle", { cx: x, cy: y, r: 3.6, "data-source": source }));
    }
  }
}

function junctionAt(x: number, y: number, branches: Point[][]) {
  const directions = new Set<string>();
  for (const path of branches) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      if (x < Math.min(a.x, b.x) || x > Math.max(a.x, b.x) || y < Math.min(a.y, b.y) || y > Math.max(a.y, b.y)) continue;
      for (const p of [a, b]) {
        if (p.x !== x) directions.add(p.x > x ? "E" : "W");
        if (p.y !== y) directions.add(p.y > y ? "S" : "N");
      }
    }
  }
  return directions.size >= 3;
}

// Follow all sufficient inputs, including ties. A flip-flop's stored value
// belongs to a previous edge, so its current inputs cannot explain it.
function traceOutput(root: SVGSVGElement, { draft, levels }: EditorState, output: string) {
  const { components, wires } = draft.netlist;
  const layer = root.querySelector(".editor-wires")!;
  const dots = layer.querySelector(".junctions")!;
  const signals = new Map(Array.from(layer.querySelectorAll<SVGGElement>("[data-wire-to]"), g => [g.dataset.source, g.dataset.level]));
  for (const dot of dots.querySelectorAll<SVGCircleElement>("circle")) dot.dataset.level = signals.get(dot.dataset.source);
  layer.querySelector(".trace-lines")?.remove();
  root.toggleAttribute("data-tracing", !!output);
  if (!output) return "";
  const values = new Map(components.map((p, i) => [p.id, String(componentValue(levels, p, i))]));
  const parts = new Set<string>();
  const paths = new Set<string>();
  function visit(id: string) {
    if (parts.has(id)) return;
    parts.add(id);
    const type = components.find(p => p.id === id)?.type;
    if (type === "DFF") return;
    const inputs = wires.filter(w => w.to.component === id);
    const controls = type === "OR" || type === "NOR" ? "1" : type === "AND" || type === "NAND" ? "0" : undefined;
    const decisive = inputs.filter(w => controls && values.get(w.from.component) === controls);
    for (const w of decisive.length ? decisive : inputs) {
      paths.add(wireKey(w));
      visit(w.from.component);
    }
  }
  visit(output);
  for (const g of root.querySelectorAll<SVGGElement>("[data-component]")) g.toggleAttribute("data-traced", parts.has(g.dataset.component!));
  // Redraw just the traced lines above other branches sharing the same trunk.
  const lines = svg("g", { class: "trace-lines", "aria-hidden": "true" });
  for (const g of layer.querySelectorAll<SVGGElement>("[data-wire-to]")) {
    if (!paths.has(g.dataset.wireTo!)) continue;
    const branch = svg("g", { "data-level": g.dataset.level! });
    const gap = g.querySelector(".gap")!;
    branch.append(gap.cloneNode(), svg("path", { class: "trace-band", d: gap.getAttribute("d")! }), g.querySelector(".wire-line")!.cloneNode());
    lines.append(branch);
  }
  dots.before(lines);
  const driver = wires.find(w => w.to.component === output)?.from.component;
  const gate = components.find(p => p.id === driver);
  if (!gate) return "Unconnected";
  if (gate.type === "DFF") return gate.id + " · stored value";
  if (!iec[gate.type]) return gate.id + " · " + gate.type;
  const terms = wires.filter(w => w.to.component === driver).map(w => w.from.component + "=" + values.get(w.from.component));
  return (gate.type === "NOT" ? "NOT " : "") + terms.join(" " + gate.type + " ") + " → " + values.get(output);
}

export function Schematic({ sample, live }: { sample: string; live: boolean }) {
  const { viewport, model } = useEditorView();
  const draft = useEditor(s => s.draft);
  const levels = useEditor(s => s.levels);
  const [detail, setDetail] = useState("");
  const selected = useEditor(s => s.selection?.kind === "wire" ? pinKey(s.selection.wire.from) : "");
  const outputs = draft.netlist.components.filter(c => c.type === "OUTPUT");
  const [target, setTarget] = useState(sample.endsWith("adder") ? "Cout" : outputs[0]?.id ?? "");
  const output = live && outputs.some(o => o.id === target) ? target : "";

  useEffect(() => {
    drawSheet(viewport.current!.querySelector("svg")!, model.getState(), sample);
  }, [viewport, model, sample, draft]);

  useEffect(() => {
    setDetail(traceOutput(viewport.current!.querySelector("svg")!, model.getState(), output));
  }, [viewport, model, draft, output, levels]);

  useEffect(() => {
    const root = viewport.current!;
    const wires = root.querySelectorAll<SVGGElement>("[data-wire-to]");
    function highlight(event?: Event) {
      const source = (event?.target as Element | undefined)?.closest<SVGGElement>("[data-source]")?.dataset.source ?? selected;
      for (const wire of wires) wire.toggleAttribute("data-net", wire.dataset.source === source);
    }
    highlight();
    root.addEventListener("pointerover", highlight);
    root.addEventListener("pointerleave", highlight);
    root.addEventListener("focusin", highlight);
    root.addEventListener("focusout", clear);
    function clear() { highlight(); }
    return () => {
      root.removeEventListener("pointerover", highlight);
      root.removeEventListener("pointerleave", highlight);
      root.removeEventListener("focusin", highlight);
      root.removeEventListener("focusout", clear);
    };
  }, [viewport, selected, draft]);

  if (!live || !outputs.length) return null;
  return <label className="trace">Trace
    <select aria-label="Trace output" value={output} onChange={e => setTarget(e.target.value)}>
      <option value="">Off</option>
      {outputs.map(o => <option key={o.id}>{o.id}</option>)}
    </select>
    {output && <span title={detail}>{detail}</span>}
  </label>;
}
