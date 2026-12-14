import type { CanvasView } from "./canvas-view";
import type { Follow } from "../model/command-queue";
import type { EditorModel, Selection } from "../model/editor-model";
import { pinLocation, placementCenter, placementOrigin, type Point } from "../model/layout";
import type { CanvasHit, CircuitRenderer } from "../renderer/circuit-renderer";

/** Pointer travel that turns a press into a drag. */
const DRAG_THRESHOLD = 4;

const arrowSteps: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
};

export interface CanvasController {
  /** The pointer's last position over the canvas, where keyboard placement goes. */
  pointer(): Point | undefined;
  dispose(): void;
}

/** A pointer press that may turn into a drag once it travels far enough. */
interface Press {
  pointer: number;
  pressedAt: Point;
  dragging: boolean;
}

const pinOf = (hit: CanvasHit) => (hit.kind === "pin" ? hit.pin : undefined);

function selectionOf(hit: CanvasHit): Selection | undefined {
  if (hit.kind === "component") return { kind: "component", id: hit.id };
  if (hit.kind === "pin") return { kind: "component", id: hit.pin.component };
  if (hit.kind === "wire") return { kind: "wire", wire: hit.wire };
  return undefined;
}

/** Marks a press as a drag once the pointer has travelled past the threshold. Returns whether it is a drag. */
function travel(press: Press, point: Point) {
  press.dragging ||= Math.hypot(point.x - press.pressedAt.x, point.y - press.pressedAt.y) > DRAG_THRESHOLD;
  return press.dragging;
}

/**
 * Turns pointer and keyboard gestures on the canvas into editor commands. It knows the canvas only through the
 * renderer's hit tests, so it works with any renderer.
 */
export function attachCanvasController(model: EditorModel, renderer: CircuitRenderer, camera: CanvasView): CanvasController {
  const root = renderer.element;
  /**
   * A press on a component's body or switch, which moves the component once it becomes a drag. `follow` reaches the
   * component if a name still being typed when the press began gives it a new ID.
   */
  let componentPress: (Press & { id: string; follow: Follow; offset: Point; onSwitch: boolean }) | undefined;
  /** A press on a pin that started a wire. A drag drops the wire on release. A click leaves it on the pointer. */
  let wirePress: Press | undefined;
  let pan: { pointer: number; last: Point } | undefined;
  const screen = (event: MouseEvent) => ({ x: event.clientX, y: event.clientY });
  let pointerOnCanvas: Point | undefined;
  /** Set when a pointer gesture already handled the press, so the click that follows does not select. */
  let clickHandled = false;

  const at = (event: MouseEvent) => renderer.toCanvas(event.clientX, event.clientY);
  const pinUnder = (event: MouseEvent) => pinOf(renderer.hitAtPoint(event.clientX, event.clientY));
  const wiring = () => {
    const { interaction } = model.getState();
    return interaction.kind === "wiring" ? interaction : undefined;
  };

  function endComponentPress() {
    if (componentPress?.dragging) model.dropComponent();
    componentPress = undefined;
  }

  function followPointer() {
    const { interaction } = model.getState();
    if (interaction.kind !== "placing" || !pointerOnCanvas) return;
    const at = renderer.toCanvas(pointerOnCanvas.x, pointerOnCanvas.y);
    renderer.movePreview(placementOrigin(interaction.part.type, at));
  }
  const unsubscribe = camera.subscribe(followPointer);

  const listeners: { [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void } = {
    pointerdown(event) {
      if (!event.isPrimary || pan) return;
      clickHandled = false;
      if (event.button === 1 || (camera.isHand() && event.button === 0)) {
        event.preventDefault();
        clickHandled = true;
        pan = { pointer: event.pointerId, last: screen(event) };
        root.setPointerCapture(event.pointerId);
        root.setAttribute("data-panning", "");
        return;
      }
      if (event.button !== 0) return;
      if (model.getState().interaction.kind === "placing") {
        event.preventDefault();
        return;
      }
      // A name still being typed is kept, and the press then acts on the renamed component.
      void model.settleRename();
      const hit = renderer.hitAt(event);
      const point = at(event);
      if (wirePress || wiring()) {
        // A wire following the pointer, or started from the keyboard, ends on the next press wherever it lands.
        clickHandled = true;
        wirePress = undefined;
        void model.finishWiring(pinOf(hit), point);
        return;
      }
      if (hit.kind === "pin") {
        clickHandled = true;
        wirePress = { pointer: event.pointerId, pressedAt: screen(event), dragging: false };
        root.setPointerCapture(event.pointerId);
        void model.startWiring(hit.pin, "pointer");
        return;
      }
      if (hit.kind !== "component" || hit.area === "other") return;
      const origin = model.getState().draft.positions.get(hit.id);
      if (!origin) return;
      componentPress = {
        pointer: event.pointerId, pressedAt: screen(event), dragging: false, id: hit.id, follow: model.followRenames(),
        offset: { x: point.x - origin.x, y: point.y - origin.y }, onSwitch: hit.area === "switch",
      };
      // Capturing on the pressed element keeps the following click and dblclick aimed at the component.
      (event.target as Element).setPointerCapture(event.pointerId);
    },
    pointermove(event) {
      pointerOnCanvas = screen(event);
      if (pan?.pointer === event.pointerId) {
        camera.panBy(pan.last.x - event.clientX, pan.last.y - event.clientY);
        pan.last = pointerOnCanvas;
        return;
      }
      if (model.getState().interaction.kind === "placing") return followPointer();
      const point = at(event);
      if (wirePress?.pointer === event.pointerId) {
        travel(wirePress, screen(event));
        model.aimWiring(point, pinUnder(event));
        return;
      }
      const pending = wiring();
      if (pending) {
        // A keyboard wire follows the focused pin, not the mouse.
        if (pending.source === "pointer" && !wirePress) model.aimWiring(point, pinUnder(event));
        return;
      }
      if (componentPress?.pointer !== event.pointerId || !travel(componentPress, screen(event))) return;
      const { id, follow, offset } = componentPress;
      model.dragComponent(follow(id), { x: point.x - offset.x, y: point.y - offset.y });
    },
    pointerup(event) {
      if (componentPress?.pointer === event.pointerId) {
        const { onSwitch, dragging, id, follow } = componentPress;
        if (onSwitch) {
          // A press that stays put on the switch toggles the input and leaves the selection alone.
          clickHandled = true;
          if (!dragging) void model.toggleInput(follow(id));
        }
        endComponentPress();
        return;
      }
      if (wirePress?.pointer !== event.pointerId) return;
      if (root.hasPointerCapture(event.pointerId)) root.releasePointerCapture(event.pointerId);
      const { dragging } = wirePress;
      wirePress = undefined;
      // A press and release on the pin leaves the wire on the pointer until the next press.
      if (dragging) void model.finishWiring(pinUnder(event), at(event));
    },
    lostpointercapture(event) {
      if (pan?.pointer === event.pointerId) {
        pan = undefined;
        root.removeAttribute("data-panning");
      }
      if (event.pointerId === componentPress?.pointer) endComponentPress();
    },
    pointerleave() {
      pointerOnCanvas = undefined;
    },
    click(event) {
      if (clickHandled) return;
      if (model.getState().interaction.kind === "placing") {
        const center = placementCenter(at(event));
        camera.reveal(center);
        void model.placePreview(center);
      } else model.select(selectionOf(renderer.hitAt(event)));
    },
    dblclick(event) {
      if (camera.isHand()) return;
      const hit = renderer.hitAt(event);
      if (hit.kind === "canvas") model.openPicker(at(event));
      // Quick repeated toggles are not a request to rename.
      else if (hit.kind === "component" && hit.area !== "switch") model.startRename(hit.id);
    },
    contextmenu(event) {
      event.preventDefault();
      const hit = renderer.hitAt(event);
      if (hit.kind === "canvas") model.openPicker(at(event));
      else model.select(selectionOf(hit));
    },
    keydown(event) {
      const hit = renderer.hitAt(event);
      const modified = event.ctrlKey || event.metaKey || event.altKey;
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (hit.kind === "pin") void model.activatePin(hit.pin);
        else if (hit.kind === "component" && hit.area === "switch") void model.toggleInput(hit.id);
        else model.select(selectionOf(hit));
      } else if ((event.key === "t" || event.key === "T") && !modified && hit.kind === "component" && hit.area === "switch") {
        event.preventDefault();
        void model.toggleInput(hit.id);
      } else if (hit.kind === "component" && hit.area === "body" && Object.hasOwn(arrowSteps, event.key)) {
        event.preventDefault();
        model.nudgeComponent(hit.id, arrowSteps[event.key]);
      }
    },
    focusin(event) {
      // Keyboard wiring previews the wire to whichever pin has focus.
      const pin = pinOf(renderer.hitAt(event));
      if (pin && wiring()?.source === "keyboard") {
        const { draft, definitions } = model.getState();
        model.aimWiring(pinLocation(draft, definitions, pin), pin);
      }
    },
  };

  for (const [type, listener] of Object.entries(listeners)) root.addEventListener(type, listener as EventListener);
  return {
    pointer: () => pointerOnCanvas && renderer.toCanvas(pointerOnCanvas.x, pointerOnCanvas.y),
    dispose() {
      unsubscribe();
      for (const [type, listener] of Object.entries(listeners)) root.removeEventListener(type, listener as EventListener);
    },
  };
}
