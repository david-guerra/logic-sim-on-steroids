import type { Circuit, Component, Wire, Snapshot } from "../../engine/types";
import type { Point } from "./circuit-svg";
import { mountEditorCanvas, wireKey } from "./editor-canvas";
import { createSimulator } from "./simulator";
import "./styles.css";
import "./editor.css";

type EditorKind = "INPUT" | "XOR" | "AND" | "OUTPUT";
type Selection = { kind: "component"; id: string } | { kind: "wire"; wire: Wire };

const board = document.querySelector<SVGSVGElement>("#circuit")!;
const status = document.querySelector<HTMLParagraphElement>("#status")!;
const palette = document.querySelectorAll<HTMLButtonElement>("[data-place]");
const placementName = document.querySelector<HTMLLabelElement>("#placement-name")!;
const name = document.querySelector<HTMLInputElement>("#component-id")!;
const emptyBoard = document.querySelector<HTMLParagraphElement>("#empty-board")!;
const toggle = document.querySelector<HTMLButtonElement>("#toggle-input")!;
const remove = document.querySelector<HTMLButtonElement>("#remove-selection")!;

let netlist: Circuit = { components: [], wires: [] };
let positions = new Map<string, Point>();
let simulator: ReturnType<typeof createSimulator> | undefined;
let snapshot: Snapshot | undefined;
let canvas = mountEditorCanvas(board, netlist, positions);
let placement: EditorKind | undefined;
let source: string | undefined;
let selection: Selection | undefined;
let drag: { id: string; pointer: number; offset: Point } | undefined;

function setStatus(message: string) {
  status.textContent = message;
}

function showError(error: unknown) {
  setStatus(error instanceof Error ? error.message : String(error));
}

function defaultId(kind: EditorKind) {
  const ids = new Set(netlist.components.map(({ id }) => id));
  if (kind === "INPUT" && !ids.has("A")) return "A";
  if (kind === "INPUT" && !ids.has("B")) return "B";
  const prefix = kind === "OUTPUT" ? "OUT" : kind;
  let suffix = 1;
  while (ids.has(`${prefix}${suffix}`)) suffix++;
  return `${prefix}${suffix}`;
}

function refreshControls() {
  for (const button of palette) button.setAttribute("aria-pressed", String(button.dataset.place === placement));
  board.toggleAttribute("data-placing", placement !== undefined);
  placementName.hidden = placement === undefined;
  emptyBoard.hidden = netlist.components.length > 0 || placement !== undefined;
  const selectedId = selection?.kind === "component" ? selection.id : undefined;
  const selectedWire = selection?.kind === "wire" ? selection.wire : undefined;
  const input = netlist.components.find(({ id, type }) => id === selectedId && type === "INPUT");
  toggle.hidden = !input;
  if (input) toggle.textContent = `Toggle ${input.id}`;
  remove.disabled = !selection;
  remove.textContent = selectedWire ? "Remove wire" : "Delete component";
  for (const element of board.querySelectorAll<SVGElement>("[aria-pressed]")) {
    const id = element.closest("[data-component]")?.getAttribute("data-component");
    const pressed = element.hasAttribute("data-wire-to")
      ? selectedWire !== undefined && element.dataset.wireTo === wireKey(selectedWire)
      : id === (element.dataset.pin === "out" ? source : selectedId);
    element.setAttribute("aria-pressed", String(pressed));
  }
  if (placement) setStatus(`Click the canvas to place ${placement}, or press Enter with the canvas focused.`);
  else if (source) setStatus(`Choose an input pin for ${source}.out.`);
  else if (selectedWire) setStatus(`${selectedWire.from.component}.out → ${wireKey(selectedWire)} · ${snapshot?.signals[selectedWire.from.component]}`);
  else if (selectedId) setStatus(`${selectedId} selected.`);
  else setStatus("Choose a component or select a pin to start wiring.");
}

function applyNetlist(next: Circuit, nextPositions = positions) {
  // An empty canvas is a draft with no simulator. Rust validates every nonempty netlist.
  const engine = next.components.length ? createSimulator(next) : undefined;
  let nextSnapshot: Snapshot | undefined;
  try {
    if (engine) {
      const previous = snapshot?.signals ?? {};
      const inputs = Object.fromEntries(next.components
        .filter(({ type, id }) => type === "INPUT" && Object.hasOwn(previous, id))
        .map(({ id }) => [id, previous[id]]));
      nextSnapshot = JSON.parse(engine.update(JSON.stringify(inputs), false)) as Snapshot;
    }
  } catch (error) {
    engine?.free();
    throw error;
  }
  simulator?.free();
  simulator = engine;
  snapshot = nextSnapshot;
  netlist = next;
  positions = nextPositions;
  drag = undefined;
  canvas = mountEditorCanvas(board, netlist, positions);
  if (snapshot) canvas.paint(snapshot.signals);
}

function boardPoint(event: PointerEvent | MouseEvent) {
  return new DOMPoint(event.clientX, event.clientY).matrixTransform(board.getScreenCTM()!.inverse());
}

function clampPosition({ x, y }: Point): Point {
  const { width, height } = board.viewBox.baseVal;
  return { x: Math.max(12, Math.min(x, width - 120)), y: Math.max(48, Math.min(y, height - 48)) };
}

function place(point: Point) {
  if (!placement) return;
  const part: Component = { id: name.value.trim(), type: placement };
  if (placement === "INPUT") part.initial = 0;
  try {
    applyNetlist({ ...netlist, components: [...netlist.components, part] },
      new Map(positions).set(part.id, clampPosition(point)));
    selection = { kind: "component", id: part.id };
    placement = undefined;
    refreshControls();
    board.querySelector<SVGElement>(`[data-component="${part.id}"] .component-handle`)?.focus();
  } catch (error) {
    showError(error);
    name.focus();
  }
}

function selectPin(id: string, pin: "out" | Wire["to"]["pin"]) {
  if (pin === "out") {
    source = source === id ? undefined : id;
    selection = undefined;
    refreshControls();
    return;
  }
  if (!source) {
    setStatus("Choose an output pin first.");
    return;
  }
  const wire: Wire = { from: { component: source, pin: "out" }, to: { component: id, pin } };
  try {
    applyNetlist({ ...netlist, wires: [...netlist.wires, wire] });
    source = undefined;
    selection = { kind: "wire", wire };
    refreshControls();
    board.querySelector<SVGElement>(`[data-wire-to="${wireKey(wire)}"]`)?.focus();
  } catch (error) {
    showError(error);
  }
}

function activate(target: SVGElement, point?: Point) {
  if (placement) {
    const index = netlist.components.length % 20;
    place(point ?? { x: 60 + (index % 5) * 170, y: 75 + Math.floor(index / 5) * 110 });
    return;
  }
  const id = target.closest<SVGGElement>("[data-component]")?.dataset.component;
  const pin = target.closest<SVGElement>("[data-pin]")?.dataset.pin;
  if (id && pin) {
    selectPin(id, pin as "out" | Wire["to"]["pin"]);
    return;
  }
  const key = target.closest<SVGGElement>("[data-wire-to]")?.dataset.wireTo;
  const wire = key && netlist.wires.find((candidate) => wireKey(candidate) === key);
  source = undefined;
  selection = id ? { kind: "component", id } : wire ? { kind: "wire", wire } : undefined;
  refreshControls();
}

function removeSelection() {
  if (!selection) return;
  if (selection.kind === "component") {
    const { id } = selection;
    const nextPositions = new Map(positions);
    nextPositions.delete(id);
    applyNetlist({
      components: netlist.components.filter((part) => part.id !== id),
      wires: netlist.wires.filter(({ from, to }) => from.component !== id && to.component !== id),
    }, nextPositions);
  } else {
    const { wire } = selection;
    applyNetlist({ ...netlist, wires: netlist.wires.filter((candidate) => candidate !== wire) });
  }
  selection = undefined;
  refreshControls();
  board.focus();
}

for (const button of palette) {
  button.onclick = () => {
    const kind = button.dataset.place as EditorKind;
    placement = placement === kind ? undefined : kind;
    if (placement) name.value = defaultId(placement);
    selection = undefined;
    source = undefined;
    refreshControls();
  };
}

board.addEventListener("click", (event) => activate(event.target as SVGElement, boardPoint(event)));
board.addEventListener("pointerdown", (event) => {
  if (placement || !event.isPrimary || event.button !== 0) return;
  const target = event.target as SVGElement;
  const id = target.closest<SVGGElement>("[data-component]")?.dataset.component;
  if (!id || !target.matches(".component-handle")) return;
  const point = boardPoint(event);
  const origin = positions.get(id)!;
  drag = { id, pointer: event.pointerId, offset: { x: point.x - origin.x, y: point.y - origin.y } };
  target.setPointerCapture(event.pointerId);
});
board.addEventListener("pointermove", (event) => {
  if (!drag || event.pointerId !== drag.pointer) return;
  const { x, y } = boardPoint(event);
  positions.set(drag.id, clampPosition({ x: Math.round(x - drag.offset.x), y: Math.round(y - drag.offset.y) }));
  canvas.drawPositions(drag.id);
});
board.addEventListener("lostpointercapture", (event) => {
  if (event.pointerId === drag?.pointer) drag = undefined;
});

const moves: Record<string, Point> = {
  ArrowUp: { x: 0, y: -12 }, ArrowDown: { x: 0, y: 12 },
  ArrowLeft: { x: -12, y: 0 }, ArrowRight: { x: 12, y: 0 },
};
board.addEventListener("keydown", (event) => {
  const target = event.target as SVGElement;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    activate(target);
  }
  if ((event.key === "Delete" || event.key === "Backspace") && selection) {
    event.preventDefault();
    removeSelection();
  }
  const id = target.closest<SVGGElement>("[data-component]")?.dataset.component;
  if (id && target.matches(".component-handle") && Object.hasOwn(moves, event.key)) {
    event.preventDefault();
    const { x, y } = positions.get(id)!;
    const move = moves[event.key];
    positions.set(id, clampPosition({ x: x + move.x, y: y + move.y }));
    canvas.drawPositions(id);
  }
});
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  const restoreFocus = document.activeElement === name;
  placement = undefined;
  source = undefined;
  selection = undefined;
  refreshControls();
  if (restoreFocus) board.focus();
});

remove.onclick = removeSelection;
toggle.onclick = () => {
  if (!simulator || !snapshot || selection?.kind !== "component") return;
  const { id } = selection;
  snapshot = JSON.parse(simulator.update(JSON.stringify({ [id]: snapshot.signals[id] === 1 ? 0 : 1 }), false)) as Snapshot;
  canvas.paint(snapshot.signals);
  setStatus(`${id} is ${snapshot.signals[id]}.`);
};
