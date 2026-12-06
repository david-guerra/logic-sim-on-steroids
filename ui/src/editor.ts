import type { Circuit, Component, Signals, Snapshot, Wire } from "../../engine/types";
import type { Point } from "./circuit-svg";
import {
  addComponent, connect, defaultId, disconnect, findComponent, pinKey, pinsOf, removeComponent, renameComponent,
  wireBetween, wireKey, type Draft, type EditorKind, type PinRef,
} from "./circuit-edits";
import {
  BODY_CENTER, fitCanvas, HANDLE_TOP, mountEditorCanvas, pinPoint, type PendingWire, type WireTarget,
} from "./editor-canvas";
import { createSimulator } from "./simulator";
import "./styles.css";
import "./editor.css";

type Selection = { kind: "component"; id: string } | { kind: "wire"; wire: Wire };

/**
 * A wire being drawn from an anchor pin. `pointer` is set while a pointer drags it. Afterwards it follows the
 * hovering pointer, or the focused pin when the keyboard started it.
 */
interface Wiring extends PendingWire {
  pointer?: number;
  pressedAt?: Point;
  dragging: boolean;
  followsFocus: boolean;
}

/** Pointer travel that turns a press into a drag. */
const DRAG_THRESHOLD = 4;

function element<T extends Element>(selector: string) {
  return document.querySelector<T>(selector)!;
}

const board = element<SVGSVGElement>("#circuit");
const viewport = element<HTMLDivElement>("#canvas-scroll");
const status = element<HTMLParagraphElement>("#status");
const emptyBoard = element<HTMLDivElement>("#empty-board");
const picker = element<HTMLDivElement>("#component-picker");
const renameForm = element<HTMLFormElement>("#rename");
const renameInput = element<HTMLInputElement>("#component-id");
const hint = element<HTMLParagraphElement>("#canvas-hint");
const actions = element<HTMLDivElement>("#selection-actions");
const shortcuts = element<HTMLElement>("#shortcuts");
const shortcutsToggle = element<HTMLButtonElement>("#shortcuts-toggle");
const action = (name: string) => actions.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;

let draft: Draft = { netlist: { components: [], wires: [] }, positions: new Map() };
let simulator: ReturnType<typeof createSimulator> | undefined;
let snapshot: Snapshot | undefined;
let canvas = mountEditorCanvas(board, draft.netlist, draft.positions);
let selection: Selection | undefined;
let wiring: Wiring | undefined;
/** Where the open component picker places its choice. */
let placementPoint: Point | undefined;
/** The component whose ID is being edited on the canvas. */
let renaming: string | undefined;
/** A press on a component. It moves the component once it travels past the drag threshold. */
let drag: { id: string; pointer: number; offset: Point; pressedAt: Point; moved: boolean; onSwitch: boolean } | undefined;
/** The pointer's last position over the canvas, where keyboard placement goes. */
let pointerOnCanvas: Point | undefined;
/** Set when a pointer gesture already handled the press, so the click that follows does not select. */
let clickHandled = false;
let hintTimer: number | undefined;

function errorMessage(error: unknown) {
  // Engine messages number wires by index, which means little on a canvas.
  return (error instanceof Error ? error.message : String(error)).replace(/^wire \d+: /, "");
}

/** Returns the engine's reason for rejecting a netlist, or null when it is valid. */
function rejection(netlist: Circuit) {
  try {
    createSimulator(netlist).free();
    return null;
  } catch (error) {
    return errorMessage(error);
  }
}

/** The values in `signals` that belong to the netlist's INPUT components. */
function inputsOf(netlist: Circuit, signals: Signals): Signals {
  return Object.fromEntries(netlist.components
    .filter(({ type, id }) => type === "INPUT" && Object.hasOwn(signals, id))
    .map(({ id }) => [id, signals[id]]));
}

function inputValues() {
  return inputsOf(draft.netlist, snapshot?.signals ?? {});
}

/** Validates a draft with the Rust engine, then shows it. Throws and leaves the canvas unchanged if invalid. */
function applyDraft(next: Draft, inputs = inputValues()) {
  // An empty canvas has no simulator. Rust validates every nonempty netlist.
  const engine = next.netlist.components.length ? createSimulator(next.netlist) : undefined;
  let nextSnapshot: Snapshot | undefined;
  try {
    if (engine) nextSnapshot = JSON.parse(engine.update(JSON.stringify(inputsOf(next.netlist, inputs)), false)) as Snapshot;
  } catch (error) {
    engine?.free();
    throw error;
  }
  simulator?.free();
  simulator = engine;
  snapshot = nextSnapshot;
  draft = next;
  drag = undefined;
  canvas = mountEditorCanvas(board, draft.netlist, draft.positions);
  fitCanvas(board, viewport, draft.positions);
  if (snapshot) canvas.paint(snapshot.signals);
}

function boardPoint(event: PointerEvent | MouseEvent): Point {
  const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(board.getScreenCTM()!.inverse());
  return { x: Math.round(x), y: Math.round(y) };
}

function clampPosition({ x, y }: Point): Point {
  const { width, height } = board.viewBox.baseVal;
  return { x: Math.max(12, Math.min(x, width - 120)), y: Math.max(48, Math.min(y, height - 48)) };
}

function componentOf(target: EventTarget | null) {
  return (target as Element | null)?.closest<SVGGElement>("[data-component]")?.dataset.component;
}

function pinOf(target: EventTarget | null): PinRef | undefined {
  const port = (target as Element | null)?.closest<SVGElement>("[data-pin]");
  const component = componentOf(port ?? null);
  return port && component ? { component, pin: port.dataset.pin! } : undefined;
}

function pinAt(event: PointerEvent) {
  return pinOf(document.elementFromPoint(event.clientX, event.clientY));
}

function locate({ component, pin }: PinRef) {
  return pinPoint(findComponent(draft, component)!, draft.positions.get(component)!, pin);
}

/** Positions an overlay at canvas coordinates, kept inside the canvas. The overlay must be visible. */
function positionOverlay(overlay: HTMLElement, left: number, top: number) {
  const { width, height } = board.viewBox.baseVal;
  overlay.style.left = `${Math.max(4, Math.min(left, width - overlay.offsetWidth - 4))}px`;
  overlay.style.top = `${Math.max(4, Math.min(top, height - overlay.offsetHeight - 4))}px`;
}

/** Shows feedback beside the interaction that caused it. */
function showHint(message: string, at: Point, tone: "error" | "info" = "error") {
  hint.textContent = message;
  hint.dataset.tone = tone;
  hint.hidden = false;
  positionOverlay(hint, at.x - hint.offsetWidth / 2, at.y + 16);
  window.clearTimeout(hintTimer);
  hintTimer = window.setTimeout(() => { hint.hidden = true; }, 6000);
}

function hideHint() {
  window.clearTimeout(hintTimer);
  hint.hidden = true;
}

function focusComponent(id: string) {
  board.querySelector<SVGElement>(`[data-component="${CSS.escape(id)}"] .component-handle`)?.focus();
}

/** Brings the pressed states, status line, empty-canvas hint, and selection actions up to date. */
function refresh() {
  emptyBoard.hidden = draft.netlist.components.length > 0 || placementPoint !== undefined;
  const selectedId = selection?.kind === "component" ? selection.id : undefined;
  const selectedWire = selection?.kind === "wire" ? selection.wire : undefined;
  const anchor = wiring && pinKey(wiring.anchor);
  for (const target of board.querySelectorAll<SVGElement>("[aria-pressed]")) {
    const id = componentOf(target);
    const pressed = target.hasAttribute("data-wire-to")
      ? selectedWire !== undefined && target.dataset.wireTo === wireKey(selectedWire)
      : target.dataset.pin ? anchor === pinKey({ component: id!, pin: target.dataset.pin }) : id === selectedId;
    target.setAttribute("aria-pressed", String(pressed));
  }
  if (placementPoint) status.textContent = "Choose a component to place it at the pointer.";
  else if (renaming !== undefined) status.textContent = "Type an ID, then press Enter. Press Esc to keep the current ID.";
  else if (wiring) status.textContent = `Connect ${pinKey(wiring.anchor)} to a highlighted pin. Press Esc to cancel.`;
  else if (selectedWire) status.textContent = `${selectedWire.from.component}.out → ${wireKey(selectedWire)} carries ${snapshot?.signals[selectedWire.from.component]}.`;
  else if (selectedId) status.textContent = `${selectedId} selected.`;
  else if (draft.netlist.components.length === 0) status.textContent = "Double-click the canvas or press A to add a component.";
  else status.textContent = "Drag a component to move it. Drag from a pin to wire it.";
  showSelectionActions();
}

/** Shows the actions for the selection beside it, unless another interaction is under way. */
function showSelectionActions() {
  const current = renaming === undefined && !wiring && !placementPoint && !drag?.moved ? selection : undefined;
  actions.hidden = !current;
  if (!current) return;
  if (current.kind === "component") {
    const part = findComponent(draft, current.id)!;
    action("toggle").hidden = part.type !== "INPUT";
    action("rename").hidden = false;
    action("delete").setAttribute("aria-label", `Delete ${part.id}`);
    const { x, y } = draft.positions.get(part.id)!;
    const above = y + HANDLE_TOP - 6 - actions.offsetHeight;
    positionOverlay(actions, x + BODY_CENTER.x - actions.offsetWidth / 2, above >= 4 ? above : y + 51);
    return;
  }
  const key = wireKey(current.wire);
  action("toggle").hidden = true;
  action("rename").hidden = true;
  action("delete").setAttribute("aria-label", `Delete wire ${current.wire.from.component}.out → ${key}`);
  const line = board.querySelector<SVGPathElement>(`[data-wire-to="${CSS.escape(key)}"] .wire-line`)!;
  const middle = line.getPointAtLength(line.getTotalLength() / 2);
  positionOverlay(actions, middle.x - actions.offsetWidth / 2, middle.y - 12 - actions.offsetHeight);
}

// Component picker

function openPicker(at: Point) {
  settleRename();
  cancelWiring();
  selection = undefined;
  placementPoint = at;
  picker.hidden = false;
  const { height } = board.viewBox.baseVal;
  const below = at.y + 12 + picker.offsetHeight <= height;
  positionOverlay(picker, at.x + 12, below ? at.y + 12 : at.y - 12 - picker.offsetHeight);
  canvas.markPlacement(at);
  picker.querySelector<HTMLButtonElement>("[data-place]")!.focus();
  refresh();
}

function closePicker() {
  if (!placementPoint) return;
  placementPoint = undefined;
  picker.hidden = true;
  canvas.markPlacement();
  refresh();
}

function placeComponent(kind: EditorKind) {
  const at = placementPoint;
  if (!at) return;
  closePicker();
  const part: Component = { id: defaultId(draft, kind), type: kind };
  if (kind === "INPUT") part.initial = 0;
  const origin = clampPosition({ x: at.x - BODY_CENTER.x, y: at.y - BODY_CENTER.y });
  try {
    applyDraft(addComponent(draft, part, origin));
  } catch (error) {
    showHint(errorMessage(error), at);
    board.focus();
    return;
  }
  selection = { kind: "component", id: part.id };
  startRename(part.id);
}

/** Picks a spot for a component added without a double-click: the pointer, beside the selection, or the visible center. */
function placementSpot(): Point {
  let at: Point;
  if (pointerOnCanvas) at = pointerOnCanvas;
  else if (selection?.kind === "component") {
    const { x, y } = draft.positions.get(selection.id)!;
    at = { x: x + BODY_CENTER.x + 190, y };
  } else {
    at = { x: viewport.scrollLeft + viewport.clientWidth / 2, y: viewport.scrollTop + viewport.clientHeight / 2 };
  }
  const centers = [...draft.positions.values()].map(({ x, y }) => ({ x: x + BODY_CENTER.x, y }));
  // Step down past components near the spot so a new one does not cover them.
  while (centers.some(({ x, y }) => Math.abs(x - at.x) < 120 && Math.abs(y - at.y) < 90)) at = { x: at.x, y: at.y + 110 };
  return { x: Math.round(at.x), y: Math.round(at.y) };
}

const pickerKeys: Record<string, EditorKind> = { i: "INPUT", x: "XOR", a: "AND", o: "OUTPUT" };

for (const choice of picker.querySelectorAll<HTMLButtonElement>("[data-place]")) {
  choice.addEventListener("click", () => placeComponent(choice.dataset.place as EditorKind));
}
picker.addEventListener("keydown", (event) => {
  const choices = [...picker.querySelectorAll<HTMLButtonElement>("[data-place]")];
  const index = choices.indexOf(document.activeElement as HTMLButtonElement);
  const letter = event.key.toLowerCase();
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    choices[(index + (event.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length].focus();
  } else if (event.key === "Home" || event.key === "End") {
    choices[event.key === "Home" ? 0 : choices.length - 1].focus();
  } else if (event.key === "Enter" || event.key === " ") {
    placeComponent(choices[Math.max(index, 0)].dataset.place as EditorKind);
  } else if (event.key === "Tab") {
    closePicker();
    board.focus();
  } else if (!event.ctrlKey && !event.metaKey && !event.altKey && Object.hasOwn(pickerKeys, letter)) {
    placeComponent(pickerKeys[letter]);
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
});
element<HTMLButtonElement>("#add-component").addEventListener("click", () => openPicker(placementSpot()));

// Naming components on the canvas

function startRename(id: string) {
  closePicker();
  renaming = id;
  selection = { kind: "component", id };
  renameForm.hidden = false;
  renameInput.value = id;
  const { x, y } = draft.positions.get(id)!;
  positionOverlay(renameForm, x + BODY_CENTER.x - renameForm.offsetWidth / 2, y + HANDLE_TOP - 3);
  renameInput.focus();
  renameInput.select();
  refresh();
}

function renameFieldBottom() {
  return { x: renameForm.offsetLeft + renameForm.offsetWidth / 2, y: renameForm.offsetTop + renameForm.offsetHeight };
}

/** Applies the typed ID. Returns false and keeps the field open when the engine rejects it. */
function commitRename() {
  if (renaming === undefined) return true;
  const from = renaming;
  const to = renameInput.value.trim();
  if (to !== from) {
    const inputs = inputValues();
    if (Object.hasOwn(inputs, from)) inputs[to] = inputs[from];
    try {
      applyDraft(renameComponent(draft, from, to), inputs);
    } catch (error) {
      showHint(errorMessage(error), renameFieldBottom());
      renameInput.select();
      return false;
    }
  }
  closeRename(to);
  return true;
}

function cancelRename() {
  if (renaming !== undefined) closeRename(renaming);
}

/**
 * Ends a pending rename before another action starts. A valid ID is kept. An invalid one is discarded and its
 * error stays visible. Returns true when keeping the ID redrew the canvas.
 */
function settleRename() {
  if (renaming === undefined) return false;
  const id = renaming;
  const changed = renameInput.value.trim() !== id;
  if (commitRename()) return changed;
  renaming = undefined;
  renameForm.hidden = true;
  selection = { kind: "component", id };
  refresh();
  return false;
}

function closeRename(id: string) {
  renaming = undefined;
  renameForm.hidden = true;
  selection = { kind: "component", id };
  hideHint();
  refresh();
  focusComponent(id);
}

renameForm.addEventListener("submit", (event) => {
  event.preventDefault();
  commitRename();
});
renameInput.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  event.preventDefault();
  event.stopPropagation();
  cancelRename();
});
renameInput.addEventListener("blur", settleRename);

// Wiring

/** Asks the engine which pins the anchor can connect to, and why the others are rejected. */
function wiringTargets(anchor: PinRef) {
  const targets = new Map<string, WireTarget>();
  for (const part of draft.netlist.components) {
    for (const name of pinsOf(part.type)) {
      const pin = { component: part.id, pin: name };
      if (pinKey(pin) === pinKey(anchor)) continue;
      targets.set(pinKey(pin), { pin, reason: rejection(connect(draft, wireBetween(anchor, pin)).netlist) });
    }
  }
  return targets;
}

/** Starts a wire from a pin. A pointer press drags it; without one, the keyboard aims it at the focused pin. */
function startWiring(anchor: PinRef, pointer?: PointerEvent) {
  settleRename();
  closePicker();
  hideHint();
  selection = undefined;
  wiring = {
    anchor, targets: wiringTargets(anchor), dragging: false, followsFocus: !pointer,
    end: pointer ? boardPoint(pointer) : locate(anchor),
    pointer: pointer?.pointerId, pressedAt: pointer && boardPoint(pointer),
  };
  if (pointer) board.setPointerCapture(pointer.pointerId);
  canvas.drawPendingWire(wiring);
  refresh();
}

/** Moves the loose end of the pending wire and previews the pin under it. */
function aimWiring(end: Point, over?: PinRef) {
  if (!wiring) return;
  wiring.end = end;
  wiring.snapped = over && wiring.targets.get(pinKey(over));
  canvas.drawPendingWire(wiring);
  if (!wiring.snapped) {
    hideHint();
    return;
  }
  const { pin, reason } = wiring.snapped;
  const { from, to } = wireBetween(wiring.anchor, pin);
  showHint(reason ?? `Connect ${pinKey(from)} to ${pinKey(to)}`, locate(pin), reason ? "error" : "info");
}

function cancelWiring() {
  if (!wiring) return;
  if (wiring.pointer !== undefined && board.hasPointerCapture(wiring.pointer)) board.releasePointerCapture(wiring.pointer);
  wiring = undefined;
  canvas.drawPendingWire();
  refresh();
}

/** Connects the pending wire to a pin. Without a pin, or on a rejected pin, the circuit stays as it was. */
function finishWiring(target: PinRef | undefined, at: Point) {
  if (!wiring) return;
  const { anchor } = wiring;
  cancelWiring();
  if (!target || pinKey(target) === pinKey(anchor)) {
    showHint("Wire canceled. Release on a highlighted pin to connect.", at, "info");
    return;
  }
  const wire = wireBetween(anchor, target);
  try {
    applyDraft(connect(draft, wire));
  } catch (error) {
    showHint(errorMessage(error), locate(target));
    return;
  }
  hideHint();
  selection = { kind: "wire", wire };
  refresh();
  board.querySelector<SVGElement>(`[data-wire-to="${wireKey(wire)}"]`)?.focus();
}

/** Starts a wire from a pin, or finishes the pending wire there. Used by the keyboard. */
function activatePin(target: PinRef, at: Point) {
  if (!wiring) startWiring(target);
  else if (pinKey(target) === pinKey(wiring.anchor)) cancelWiring();
  else finishWiring(target, at);
}

// Simulation

function toggleInput(id: string) {
  if (!simulator || !snapshot) return;
  const next = snapshot.signals[id] === 1 ? 0 : 1;
  snapshot = JSON.parse(simulator.update(JSON.stringify({ [id]: next }), false)) as Snapshot;
  canvas.paint(snapshot.signals);
  status.textContent = `${id} is ${next}.`;
}

// Selection and editing

function select(target: EventTarget | null) {
  const id = componentOf(target);
  const key = (target as Element | null)?.closest<SVGGElement>("[data-wire-to]")?.dataset.wireTo;
  const wire = key ? draft.netlist.wires.find((candidate) => wireKey(candidate) === key) : undefined;
  selection = id ? { kind: "component", id } : wire ? { kind: "wire", wire } : undefined;
  refresh();
}

function removeSelection() {
  if (!selection) return;
  applyDraft(selection.kind === "component" ? removeComponent(draft, selection.id) : disconnect(draft, selection.wire));
  selection = undefined;
  refresh();
  board.focus();
}

action("toggle").addEventListener("click", () => {
  if (selection?.kind === "component") toggleInput(selection.id);
});
action("rename").addEventListener("click", () => {
  if (selection?.kind === "component") startRename(selection.id);
});
action("delete").addEventListener("click", removeSelection);

function isEmptyCanvas(target: EventTarget | null) {
  return !(target as Element).closest("[data-component], [data-wire-to]");
}

board.addEventListener("click", (event) => {
  if (clickHandled) return;
  select(event.target);
});
board.addEventListener("dblclick", (event) => {
  if (isEmptyCanvas(event.target)) {
    openPicker(boardPoint(event));
    return;
  }
  // Quick repeated toggles are not a request to rename.
  const id = componentOf(event.target);
  if (id && !pinOf(event.target) && !(event.target as Element).closest(".input-switch")) startRename(id);
});
board.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  if (isEmptyCanvas(event.target)) openPicker(boardPoint(event));
  else select(event.target);
});
board.addEventListener("pointerdown", (event) => {
  clickHandled = false;
  if (!event.isPrimary || event.button !== 0) return;
  // Keeping a name still being typed redraws the canvas, so find what is under the pointer again.
  const target = (settleRename() ? document.elementFromPoint(event.clientX, event.clientY) : event.target) as SVGElement | null;
  if (!target) return;
  if (wiring) {
    // A wire following the pointer ends on the next press, wherever it lands.
    clickHandled = true;
    finishWiring(pinOf(target), boardPoint(event));
    return;
  }
  const pin = pinOf(target);
  if (pin) {
    clickHandled = true;
    startWiring(pin, event);
    return;
  }
  const id = componentOf(target);
  const onSwitch = target.closest(".input-switch") !== null;
  if (!id || !(onSwitch || target.matches(".component-handle"))) return;
  const point = boardPoint(event);
  const origin = draft.positions.get(id)!;
  drag = {
    id, pointer: event.pointerId, offset: { x: point.x - origin.x, y: point.y - origin.y },
    pressedAt: point, moved: false, onSwitch,
  };
  // Capturing on the pressed element keeps the following click and dblclick aimed at the component.
  target.setPointerCapture(event.pointerId);
});
board.addEventListener("pointermove", (event) => {
  pointerOnCanvas = boardPoint(event);
  if (wiring) {
    const at = boardPoint(event);
    if (wiring.pointer === event.pointerId && !wiring.dragging) {
      wiring.dragging = Math.hypot(at.x - wiring.pressedAt!.x, at.y - wiring.pressedAt!.y) > DRAG_THRESHOLD;
    }
    const hovering = wiring.pointer === undefined && !wiring.followsFocus;
    if (hovering || wiring.pointer === event.pointerId) aimWiring(at, pinAt(event));
    return;
  }
  if (!drag || event.pointerId !== drag.pointer) return;
  const { x, y } = boardPoint(event);
  if (!drag.moved && Math.hypot(x - drag.pressedAt.x, y - drag.pressedAt.y) > DRAG_THRESHOLD) {
    drag.moved = true;
    actions.hidden = true;
  }
  if (!drag.moved) return;
  // Moves change only the layout, which the engine does not check, so they update the draft's positions in place.
  draft.positions.set(drag.id, clampPosition({ x: x - drag.offset.x, y: y - drag.offset.y }));
  canvas.drawPositions(drag.id);
});
board.addEventListener("pointerup", (event) => {
  if (drag?.pointer === event.pointerId && drag.onSwitch) {
    // A press that stays put on the switch toggles the input and leaves the selection alone.
    clickHandled = true;
    if (!drag.moved) toggleInput(drag.id);
    return;
  }
  if (!wiring || wiring.pointer !== event.pointerId) return;
  board.releasePointerCapture(event.pointerId);
  if (wiring.dragging) {
    finishWiring(pinAt(event), boardPoint(event));
    return;
  }
  // A press and release on the pin leaves the wire on the pointer until the next press.
  wiring.pointer = undefined;
  refresh();
});
board.addEventListener("pointerleave", () => { pointerOnCanvas = undefined; });
board.addEventListener("lostpointercapture", (event) => {
  if (event.pointerId !== drag?.pointer) return;
  drag = undefined;
  fitCanvas(board, viewport, draft.positions);
  showSelectionActions();
});

const moves: Record<string, Point> = {
  ArrowUp: { x: 0, y: -12 }, ArrowDown: { x: 0, y: 12 },
  ArrowLeft: { x: -12, y: 0 }, ArrowRight: { x: 12, y: 0 },
};
board.addEventListener("keydown", (event) => {
  const target = event.target as SVGElement;
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    const pin = pinOf(target);
    const id = componentOf(target);
    if (pin) activatePin(pin, locate(pin));
    else if (id && target.closest(".input-switch")) toggleInput(id);
    else select(target);
  }
  const id = componentOf(target);
  if (id && target.matches(".component-handle") && Object.hasOwn(moves, event.key)) {
    event.preventDefault();
    const { x, y } = draft.positions.get(id)!;
    const move = moves[event.key];
    draft.positions.set(id, clampPosition({ x: x + move.x, y: y + move.y }));
    canvas.drawPositions(id);
    showSelectionActions();
  }
});
board.addEventListener("focusin", (event) => {
  // Keyboard wiring previews the wire to whichever pin has focus.
  if (!wiring?.followsFocus) return;
  const pin = pinOf(event.target);
  if (pin) aimWiring(locate(pin), pin);
});
function showShortcuts(open: boolean) {
  shortcuts.hidden = !open;
  shortcutsToggle.setAttribute("aria-expanded", String(open));
}
shortcutsToggle.addEventListener("click", () => showShortcuts(shortcuts.hidden));

/** Esc backs out of one thing at a time: the shortcuts, the picker, a pending wire, then the selection. */
function backOut() {
  if (!shortcuts.hidden) {
    showShortcuts(false);
  } else if (placementPoint) {
    closePicker();
    board.focus();
  } else if (wiring) {
    const at = locate(wiring.anchor);
    cancelWiring();
    showHint("Wire canceled.", at, "info");
  } else {
    selection = undefined;
    hideHint();
    refresh();
  }
}

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}

// Feedback belongs to the interaction that caused it. Capturing clears it before a new press can show its own.
document.addEventListener("pointerdown", hideHint, true);
document.addEventListener("pointerdown", (event) => {
  const target = event.target as Node;
  if (placementPoint && !picker.contains(target)) closePicker();
  if (!shortcuts.hidden && !shortcuts.contains(target) && !shortcutsToggle.contains(target)) showShortcuts(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    backOut();
    return;
  }
  const { key, target } = event;
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isTyping(target)) return;
  // Editing keys act on the circuit only while focus is on the canvas, or nowhere in particular.
  const onCanvas = target === document.body || viewport.contains(target as Node);
  const selectedId = selection?.kind === "component" ? selection.id : undefined;
  const switchId = (target as Element).closest?.(".input-switch") ? componentOf(target) : undefined;
  const toggleId = switchId ?? (selectedId && findComponent(draft, selectedId)?.type === "INPUT" ? selectedId : undefined);
  if (key === "a" || key === "A") openPicker(placementSpot());
  else if (key === "?") showShortcuts(shortcuts.hidden);
  else if (!onCanvas) return;
  else if ((key === "t" || key === "T") && toggleId) toggleInput(toggleId);
  else if (key === "F2" && selectedId !== undefined) startRename(selectedId);
  else if ((key === "Delete" || key === "Backspace") && selection) removeSelection();
  else return;
  event.preventDefault();
});

new ResizeObserver(() => fitCanvas(board, viewport, draft.positions)).observe(viewport);
refresh();
