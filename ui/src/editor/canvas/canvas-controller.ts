import type { CanvasView } from "./canvas-view";
import type { Follow } from "../model/command-queue";
import type { EditorModel, Selection } from "../model/editor-model";
import { pinLocation, pinNear, placementCenter, placementOrigin, type Point } from "../model/layout";
import type { CanvasHit, CircuitRenderer } from "../renderer/circuit-renderer";
import { TouchGestures } from "./touch-gestures";

/** Pointer travel that turns a press into a drag. */
const DRAG_THRESHOLD = 4;

/** A finger is broad, so a touch this many pixels from a pin still reaches it: a 44 px target. */
const TOUCH_REACH = 22;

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
  let componentPress: (Press & { id: string; follow: Follow; origin: Point; offset: Point; onSwitch: boolean }) | undefined;
  /** A press on a pin that started a wire. A drag drops the wire on release. A click leaves it on the pointer. */
  let wirePress: Press | undefined;
  let pan: { pointer: number; last: Point } | undefined;
  /** Fingers on empty canvas pan the view, and a second finger pinches it, whatever the first finger touched. */
  const touches = new TouchGestures(DRAG_THRESHOLD);
  const screen = (event: MouseEvent) => ({ x: event.clientX, y: event.clientY });
  let pointerOnCanvas: Point | undefined;
  /** Set when a pointer gesture already handled the press, so the click that follows does not select. */
  let clickHandled = false;
  /** What Space was pressed on, which it activates when it comes up unless the view panned meanwhile. */
  let spacePress: CanvasHit | undefined;

  const at = (event: MouseEvent) => renderer.toCanvas(event.clientX, event.clientY);
  /**
   * What a pointer is aimed at, from its position, which stays right while the canvas captures the pointer. A finger
   * on empty canvas or a label beside a pin reaches that pin. One on a wire, a body or a switch hits that.
   */
  function aimedAt(event: PointerEvent): CanvasHit {
    const hit = renderer.hitAtPoint(event.clientX, event.clientY);
    const beside = hit.kind === "canvas" || (hit.kind === "component" && hit.area === "other");
    if (event.pointerType !== "touch" || !beside) return hit;
    const { draft, definitions } = model.getState();
    const pin = pinNear(draft, definitions, at(event), TOUCH_REACH / camera.zoomLevel());
    return pin ? { kind: "pin", pin } : hit;
  }
  const pinUnder = (event: PointerEvent) => pinOf(aimedAt(event));
  const wiring = () => {
    const { interaction } = model.getState();
    return interaction.kind === "wiring" ? interaction : undefined;
  };

  function endComponentPress() {
    if (componentPress?.dragging) model.dropComponent();
    componentPress = undefined;
  }

  /** A second finger turns the first finger's press into a pinch, so whatever that press started is undone. */
  function cancelPress() {
    if (componentPress) {
      const { dragging, id, follow, origin } = componentPress;
      componentPress = undefined;
      if (dragging) {
        model.dragComponent(follow(id), origin);
        model.dropComponent();
      }
    }
    if (wirePress) {
      wirePress = undefined;
      model.backOut();
    }
  }

  /**
   * Gives a finger to the view when it lands on empty canvas, joins another finger, or meets the Pan tool or a
   * placement preview. One that does not move still taps: it places, ends a waiting wire, or selects. Returns whether
   * the view took the finger.
   */
  function viewTakesTouch(event: PointerEvent, hit: CanvasHit) {
    const placing = model.getState().interaction.kind === "placing";
    const onCanvas = camera.pans() || placing || hit.kind === "canvas";
    const role = touches.press(event.pointerId, screen(event), onCanvas ? "canvas" : "circuit");
    if (role === "editor") return false;
    if (role === "pinch") cancelPress();
    return true;
  }

  /** Enter or Space on the canvas: places the preview, works a pin or a switch, or selects what has focus. */
  function activate(hit: CanvasHit) {
    const { interaction } = model.getState();
    if (interaction.kind === "placing") {
      const center = pointerOnCanvas ? placementCenter(renderer.toCanvas(pointerOnCanvas.x, pointerOnCanvas.y)) : interaction.at;
      camera.reveal(center);
      void model.placePreview(center);
    } else if (hit.kind === "pin") void model.activatePin(hit.pin);
    else if (hit.kind === "component" && hit.area === "switch") void model.toggleInput(hit.id);
    else model.select(selectionOf(hit));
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
      if (event.isPrimary) clickHandled = false;
      const hit = event.pointerType === "touch" ? aimedAt(event) : renderer.hitAt(event);
      if (event.pointerType === "touch" && viewTakesTouch(event, hit)) return;
      if (!event.isPrimary || pan) return;
      if (event.button === 1 || (camera.pans() && event.button === 0)) {
        event.preventDefault();
        clickHandled = true;
        // Panning with Space held is not also a press of Space on the focused item.
        spacePress = undefined;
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
        origin, offset: { x: point.x - origin.x, y: point.y - origin.y }, onSwitch: hit.area === "switch",
      };
      // Capturing on the pressed element keeps the following click and dblclick aimed at the component.
      (event.target as Element).setPointerCapture(event.pointerId);
    },
    pointermove(event) {
      pointerOnCanvas = screen(event);
      if (event.pointerType === "touch") {
        const step = touches.move(event.pointerId, pointerOnCanvas);
        if (touches.handles(event.pointerId)) {
          if (step) camera.followFingers(step);
          return;
        }
      }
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
      if (event.pointerType === "touch") {
        const handled = touches.handles(event.pointerId);
        // A pan or pinch is not also a tap.
        if (touches.release(event.pointerId)) clickHandled = true;
        if (handled) return;
      }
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
    pointercancel(event) {
      touches.release(event.pointerId);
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
      const { interaction } = model.getState();
      if (interaction.kind === "placing") {
        const center = placementCenter(at(event));
        camera.reveal(center);
        void model.placePreview(center);
      } else if (interaction.kind === "wiring") {
        // A mouse press ends a waiting wire. A finger on empty canvas may pan instead, so its tap ends the wire here.
        void model.finishWiring(undefined, at(event));
      } else model.select(selectionOf(renderer.hitAt(event)));
    },
    dblclick(event) {
      if (camera.pans()) return;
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
      if (event.key === " ") {
        // Space also pans while held, so a press of the focused item waits for the key to come up without a pan.
        event.preventDefault();
        if (!event.repeat) spacePress = hit;
      } else if (event.key === "Enter") {
        event.preventDefault();
        activate(hit);
      } else if ((event.key === "t" || event.key === "T") && !modified && hit.kind === "component" && hit.area === "switch") {
        event.preventDefault();
        void model.toggleInput(hit.id);
      } else if (hit.kind === "component" && hit.area === "body" && Object.hasOwn(arrowSteps, event.key)) {
        event.preventDefault();
        model.nudgeComponent(hit.id, arrowSteps[event.key]);
      }
    },
    keyup(event) {
      if (event.key !== " " || !spacePress) return;
      const hit = spacePress;
      spacePress = undefined;
      activate(hit);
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
