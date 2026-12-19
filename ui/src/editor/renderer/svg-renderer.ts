import type { AuthoringCircuit, AuthoringComponent, AuthoringWire, BusComponent, SubcircuitPlacement } from "../../../../engine/types";
import type { CircuitDefinition } from "../../../../server/src/companion-protocol";
import { drawPart, svg } from "../../circuit-svg";
import type { Levels } from "../engine/circuit-engine";
import { pinKey, wireKey, type Draft, type PinRef } from "../model/circuit-edits";
import { bundleAnchor, type Bundle } from "../model/clipboard";
import { componentCount, placementLabel, componentValue, outputValue, type EditorState, type FocusTarget, type Interaction } from "../model/editor-model";
import { PORT_OUT } from "../../circuit-pins";
import { boxAround, HANDLE_TOP, placementOrigin, wireCurve, type Point } from "../model/layout";
import { selectedComponents, type Selection } from "../model/selection";
import { definitionOf, pinsFor, SUBCIRCUIT_WIDTH, type Definitions, type PinDescriptor } from "../model/subcircuit-pins";
import type { CanvasHit, CircuitRenderer } from "./circuit-renderer";
import "./svg-renderer.css";

interface DrawnPart {
  part: AuthoringComponent;
  definition?: CircuitDefinition;
  /** The position last drawn, compared by identity to find moved components. */
  at: Point | undefined;
  group: SVGGElement;
  title: SVGTitleElement;
  label: SVGTextElement;
  value?: SVGTextElement;
  handle: SVGRectElement;
  toggle?: SVGGElement;
  toggleTitle?: SVGTitleElement;
  pinLayout: PinDescriptor[];
  pins: { descriptor: PinDescriptor; port: SVGCircleElement; title: SVGTitleElement }[];
}

interface DrawnWire {
  wire: AuthoringWire;
  /** The positions of both ends last drawn, compared by identity to find moved wires. */
  ends: [Point | undefined, Point | undefined];
  label: string;
  group: SVGGElement;
  title: SVGTitleElement;
  line: SVGPathElement;
  hit: SVGPathElement;
}

const kindName = (part: AuthoringComponent) => (part.type === "DFF" ? "D flip-flop" : part.type);
const routeKey = (wire: AuthoringWire) => `${pinKey(wire.from)}>${wireKey(wire)}`;
const shortId = (id: string) => (id.length > 17 ? `${id.slice(0, 16)}…` : id);

/** A wire's curve from an output pin to an input pin, as SVG path data. */
function wirePath(start: Point, end: Point) {
  const [, first, second] = wireCurve(start, end);
  return `M ${start.x},${start.y} C ${first.x},${first.y} ${second.x},${second.y} ${end.x},${end.y}`;
}

function drawSubcircuit(part: SubcircuitPlacement, definition: CircuitDefinition | undefined, pins: PinDescriptor[]) {
  const name = definition?.name ?? part.circuitId;
  const center = SUBCIRCUIT_WIDTH / 2;
  const bottom = Math.max(0, ...pins.map(({ offset }) => offset.y)) + 15;
  const group = svg("g", {});
  group.append(
    svg("title", {}, name),
    svg("rect", { class: "body", x: 8, y: -28, width: SUBCIRCUIT_WIDTH - 16, height: bottom + 28, rx: 5 }),
    svg("text", { class: "id-label", x: center, y: -33, "text-anchor": "middle" }),
    svg("text", { class: "kind-label", x: center, y: -14, "text-anchor": "middle" },
      name.length > 26 ? `${name.slice(0, 25)}…` : name),
  );
  for (const { id, direction, offset: { x, y }, unavailable, width } of pins) {
    const input = direction === "input";
    group.append(
      svg("path", { class: unavailable ? "marks unavailable-pin" : "marks", d: `M ${x},${y} h ${input ? 8 : -8}` }),
      svg("text", {
        class: "pin-label linked-pin-label", x: input ? 15 : SUBCIRCUIT_WIDTH - 15, y: y + 3,
        "text-anchor": input ? "start" : "end",
      }, unavailable ? `${shortId(id)} ?` : width > 1 ? `${shortId(id)} [${width}]` : shortId(id)),
    );
  }
  return { group, value: undefined, bottom };
}

function drawBusPart(part: BusComponent | { id: string; type: "LOW" }, pins: PinDescriptor[]) {
  const center = PORT_OUT / 2;
  const bottom = Math.max(0, ...pins.map(({ offset }) => offset.y)) + 15;
  const group = svg("g", {});
  group.append(
    svg("title", {}),
    svg("rect", { class: "body", x: 8, y: -25, width: PORT_OUT - 16, height: bottom + 25, rx: 5 }),
    svg("text", { class: "id-label", x: center, y: -33, "text-anchor": "middle" }),
    svg("text", { class: "kind-label", x: center, y: -12, "text-anchor": "middle" }, part.type),
  );
  const showValue = part.type === "INPUT" || part.type === "OUTPUT" || part.type === "LOW";
  const value = showValue ? svg("text", { class: "node-value", x: center, y: 7, "text-anchor": "middle" }) : undefined;
  if (value) group.append(value);
  for (const { id, direction, width, offset: { x, y } } of pins) {
    const input = direction === "input";
    group.append(svg("path", { class: "marks", d: `M ${x},${y} h ${input ? 8 : -8}` }));
    const label = id.startsWith("bit") ? id.slice(3) : width > 1 ? String(width) : "";
    if (label) group.append(svg("text", {
      class: "pin-label linked-pin-label", x: input ? 14 : PORT_OUT - 14, y: y + (showValue ? -4 : 3),
      "text-anchor": input ? "start" : "end",
    }, label));
  }
  return { group, value, bottom };
}

function drawSymbol(layer: SVGGElement, part: AuthoringComponent, definition: CircuitDefinition | undefined, pins: PinDescriptor[]) {
  if (part.type === "SUBCIRCUIT") return drawSubcircuit(part, definition, pins);
  if ("width" in part || part.type === "LOW") return drawBusPart(part, pins);
  return { ...drawPart(layer, part, { x: 0, y: 0 }), bottom: 45 };
}

/** Draws the circuit as SVG in `root`. Each component and wire is a focusable element the tests and screen readers use. */
export function createSvgRenderer(root: SVGSVGElement, viewport: HTMLElement): CircuitRenderer {
  const wireLayer = svg("g", { class: "editor-wires" });
  const symbolLayer = svg("g", { class: "editor-symbols" });
  const overlay = svg("g", { class: "editor-overlay" });
  root.replaceChildren(wireLayer, symbolLayer, overlay);
  const marker = svg("g", { class: "placement-marker" });
  marker.append(svg("path", { d: "M -7,0 H 7 M 0,-7 V 7" }));
  marker.style.display = "none";
  overlay.append(marker);
  const preview = svg("g", { role: "img", class: "placement-preview" });
  function movePreview({ x, y }: Point) {
    preview.setAttribute("transform", `translate(${x},${y})`);
  }
  const pending = svg("path", { class: "pending-wire" });
  const selectionBox = svg("rect", { class: "selection-box" });
  /** The copied components the preview shows while pasting. */
  let previewBundle: Bundle | undefined;

  let netlist: AuthoringCircuit = { components: [], wires: [] };
  let parts: DrawnPart[] = [];
  const partsById = new Map<string, DrawnPart>();
  let routes = new Map<string, DrawnWire>();
  let last: EditorState | undefined;
  // Keep the focus targets in the SVG. The margin gives Firefox time to reveal symbols as the viewport moves.
  const visibility = new IntersectionObserver((entries) => {
    for (const entry of entries) entry.target.toggleAttribute("data-offscreen", !entry.isIntersecting);
  }, { root: viewport, rootMargin: "64px" });

  function createPart(part: AuthoringComponent, definition: CircuitDefinition | undefined, pinLayout: PinDescriptor[]): DrawnPart {
    const { group, value, bottom } = drawSymbol(symbolLayer, part, definition, pinLayout);
    const width = part.type === "SUBCIRCUIT" ? SUBCIRCUIT_WIDTH - 16 : 93;
    const handle = svg("rect", {
      class: "component-handle", x: 8, y: HANDLE_TOP, width, height: bottom - HANDLE_TOP, rx: 6,
      tabindex: 0, role: "button", "aria-pressed": "false",
    });
    group.append(handle);
    let toggle: SVGGElement | undefined;
    let toggleTitle: SVGTitleElement | undefined;
    if (part.type === "INPUT" && !("width" in part) && value) {
      // The switch sits above the drag handle. A press that moves still drags the input.
      toggle = svg("g", {
        class: "input-switch", role: "switch", tabindex: 0, "aria-checked": "false", "aria-keyshortcuts": "Space T",
      });
      toggleTitle = svg("title", {});
      toggle.append(
        toggleTitle,
        svg("rect", { class: "switch-track", x: 46, y: -10, width: 42, height: 20, rx: 10 }),
        svg("circle", { class: "switch-knob", cx: 67, cy: 0, r: 6 }),
      );
      value.setAttribute("x", "27");
      group.append(toggle);
    }
    const pins = pinLayout.filter(({ unavailable }) => !unavailable).map((descriptor) => {
      const { id, offset: { x, y }, width } = descriptor;
      const port = svg("circle", {
        class: "editor-pin", "data-pin": id, "data-width": width, cx: x, cy: y, r: 5, tabindex: 0, role: "button", "aria-pressed": "false",
      });
      const title = svg("title", {});
      port.append(title);
      group.append(port);
      return { descriptor, port, title };
    });
    const drawn: DrawnPart = {
      part, definition, at: undefined, group, value, handle, toggle, toggleTitle, pins, pinLayout,
      title: group.querySelector<SVGTitleElement>(":scope > title")!,
      label: group.querySelector<SVGTextElement>(".id-label")!,
    };
    writeId(drawn, part);
    return drawn;
  }

  /** Writes a component's ID into every label, so a renamed component keeps its elements and any pointer capture. */
  function writeId(drawn: DrawnPart, part: AuthoringComponent) {
    const { id } = part;
    drawn.part = part;
    drawn.group.dataset.component = id;
    drawn.title.textContent = `${id} (${drawn.definition?.name ?? kindName(part)})`;
    drawn.label.textContent = shortId(id);
    if (part.type !== "SUBCIRCUIT") {
      const kind = drawn.group.querySelector<SVGTextElement>(".kind-label");
      if (kind) kind.style.display = id.toUpperCase().replace(/_?\d+$/, "") === part.type ? "none" : "";
    }
    drawn.handle.setAttribute("aria-label", `${id} (${drawn.definition?.name ?? part.type})`);
    if (drawn.toggle) {
      drawn.toggle.setAttribute("aria-label", `Toggle ${id}`);
      drawn.toggleTitle!.textContent = `Toggle ${id}`;
    }
    for (const { descriptor, port, title } of drawn.pins) {
      const width = descriptor.width > 1 ? `, ${descriptor.width} bits` : "";
      port.setAttribute("aria-label", `${id}.${descriptor.id} ${descriptor.direction} pin${width}`);
      title.textContent = `${id}.${descriptor.id}${width}`;
    }
  }

  function createWire(wire: AuthoringWire): DrawnWire {
    const label = `${pinKey(wire.from)} → ${wireKey(wire)}`;
    const group = svg("g", { "data-wire-to": wireKey(wire), tabindex: 0, role: "button", "aria-pressed": "false" });
    const title = svg("title", {}, label);
    const line = svg("path", { class: "wire-line" });
    const hit = svg("path", { class: "wire-hit" });
    group.append(title, line, hit);
    return { wire, ends: [undefined, undefined], label, group, title, line, hit };
  }

  /** Matches the drawn components and wires to a new netlist, keeping the elements of unchanged ones. */
  function reconcile(next: AuthoringCircuit, definitions: Definitions, paused: boolean) {
    const previous = netlist;
    const nextIds = new Set(next.components.map(({ id }) => id));
    const nextParts = next.components.map((part, index) => {
      const definition = definitionOf(part, definitions);
      const pinLayout = pinsFor(part, definition, paused ? next.wires : undefined);
      const matches = (drawn: DrawnPart | undefined) => drawn?.part.type === part.type
        && drawn.definition === definition && drawn.pinLayout.length === pinLayout.length
        && drawn.pinLayout.every(({ id, direction, width, unavailable }, index) => id === pinLayout[index].id
          && direction === pinLayout[index].direction && width === pinLayout[index].width && unavailable === pinLayout[index].unavailable);
      let drawn = partsById.get(part.id);
      if (!matches(drawn)) drawn = undefined;
      if (!drawn) {
        // A component that left at the same index with the same type was renamed.
        const before = previous.components[index];
        const renamed = before && !nextIds.has(before.id) && before.type === part.type && partsById.get(before.id);
        if (renamed && matches(renamed)) drawn = renamed;
      }
      if (drawn) {
        writeId(drawn, part);
      } else {
        drawn = createPart(part, definition, pinLayout);
        visibility.observe(drawn.group);
      }
      return drawn;
    });
    const kept = new Set(nextParts);
    for (const drawn of parts) {
      if (kept.has(drawn)) continue;
      visibility.unobserve(drawn.group);
      drawn.group.remove();
    }
    parts = nextParts;
    partsById.clear();
    for (const drawn of parts) partsById.set(drawn.part.id, drawn);
    // Keep the document order of symbols matching the netlist.
    symbolLayer.append(...parts.map(({ group }) => group));

    const nextRoutes = new Map<string, DrawnWire>();
    for (const wire of next.wires) nextRoutes.set(routeKey(wire), routes.get(routeKey(wire)) ?? createWire(wire));
    for (const [key, route] of routes) if (!nextRoutes.has(key)) route.group.remove();
    routes = nextRoutes;
    wireLayer.append(...[...routes.values()].map(({ group }) => group));
    netlist = next;
  }

  function locate({ component, pin }: PinRef, positions: Draft["positions"], direction?: PinDescriptor["direction"]) {
    const { offset } = partsById.get(component)!.pinLayout.find((descriptor) =>
      descriptor.id === pin && (!direction || descriptor.direction === direction))!;
    const { x, y } = positions.get(component)!;
    return { x: x + offset.x, y: y + offset.y };
  }

  /** Moves the components whose positions changed, and redraws the wires whose ends moved. */
  function reposition(positions: Draft["positions"], pinsChanged: boolean) {
    for (const drawn of parts) {
      const at = positions.get(drawn.part.id)!;
      if (at === drawn.at) continue;
      drawn.at = at;
      drawn.group.setAttribute("transform", `translate(${at.x},${at.y})`);
    }
    for (const route of routes.values()) {
      const { wire, ends, line, hit } = route;
      const from = positions.get(wire.from.component);
      const to = positions.get(wire.to.component);
      if (!pinsChanged && from === ends[0] && to === ends[1]) continue;
      route.ends = [from, to];
      const d = wirePath(locate(wire.from, positions, "output"), locate(wire.to, positions, "input"));
      line.setAttribute("d", d);
      hit.setAttribute("d", d);
    }
  }

  function paint(levels: Levels) {
    const indexes = new Map(parts.map(({ part }, index) => [part.id, index]));
    parts.forEach(({ part, value, toggle }, index) => {
      const signal = String(componentValue(levels, part, index));
      if (value && value.dataset.level !== signal) {
        value.textContent = signal;
        value.dataset.level = signal;
      }
      if (!toggle || toggle.dataset.level === signal) return;
      toggle.dataset.level = signal;
      toggle.setAttribute("aria-checked", signal === "X" ? "mixed" : String(signal === "1"));
    });
    for (const { wire, group, title, label } of routes.values()) {
      const index = indexes.get(wire.from.component)!;
      const drawn = parts[index];
      const width = drawn.pinLayout.find(({ id, direction }) => id === wire.from.pin && direction === "output")?.width ?? 1;
      const signal = String(outputValue(levels, drawn.part, index, wire.from, width));
      if (group.dataset.width !== String(width)) {
        group.dataset.width = String(width);
        group.toggleAttribute("data-bus", width > 1);
      }
      if (group.dataset.level === signal) continue;
      group.toggleAttribute("data-unknown", signal.includes("X"));
      group.dataset.level = signal;
      const description = `${label}, signal ${signal}`;
      group.setAttribute("aria-label", description);
      title.textContent = description;
    }
  }

  /** Draws copied components and the wires between them around the preview's origin, which is their middle. */
  function drawBundle({ bundle, context }: Extract<Interaction, { kind: "pasting" }>) {
    const layouts = new Map(bundle.components.map((part) => {
      const definition = definitionOf(part, context.definitions);
      return [part.id, { part, definition, pins: pinsFor(part, definition) }];
    }));
    const pinAt = ({ component, pin }: PinRef, direction: PinDescriptor["direction"]) => {
      const { offset } = layouts.get(component)!.pins.find((descriptor) => descriptor.id === pin && descriptor.direction === direction)!;
      const at = bundle.offsets.get(component)!;
      return { x: at.x + offset.x, y: at.y + offset.y };
    };
    for (const { from, to } of bundle.wires) {
      preview.append(svg("path", { class: "preview-wire", d: wirePath(pinAt(from, "output"), pinAt(to, "input")) }));
    }
    for (const { part, definition, pins } of layouts.values()) {
      const { group } = drawSymbol(preview, part, definition, pins);
      const { x, y } = bundle.offsets.get(part.id)!;
      group.setAttribute("transform", `translate(${x},${y})`);
      group.removeAttribute("data-component");
      preview.append(group);
    }
  }

  /** Draws the placement mark, the wire being connected, and the pins it can reach. */
  function drawInteraction(interaction: Interaction, positions: Draft["positions"]) {
    if (interaction.kind === "placing") {
      preview.replaceChildren();
      const { part, context } = interaction;
      const definition = definitionOf(part, context?.definitions ?? {});
      const { group } = drawSymbol(preview, part, definition, pinsFor(part, definition));
      preview.append(group);
      group.removeAttribute("data-component");
      preview.setAttribute("aria-label", `${placementLabel(interaction)} preview`);
      overlay.append(preview);
      movePreview(placementOrigin(interaction.part.type, interaction.at));
    } else if (interaction.kind === "pasting") {
      // Pasting another copy keeps the same preview.
      if (interaction.bundle !== previewBundle) {
        preview.replaceChildren();
        drawBundle(interaction);
      }
      preview.setAttribute("aria-label", `${componentCount(interaction.bundle.components.length)} preview`);
      overlay.append(preview);
      movePreview(bundleAnchor(interaction.bundle, interaction.at));
    } else preview.remove();
    previewBundle = interaction.kind === "pasting" ? interaction.bundle : undefined;
    marker.style.display = interaction.kind === "picking" ? "" : "none";
    if (interaction.kind === "picking") marker.setAttribute("transform", `translate(${interaction.at.x},${interaction.at.y})`);
    const wiring = interaction.kind === "wiring" ? interaction : undefined;
    for (const { part, pins } of parts) {
      for (const { descriptor: { id: pin }, port } of pins) {
        const key = pinKey({ component: part.id, pin });
        const target = wiring?.targets.get(key);
        if (target) port.dataset.target = target.reason === null ? "compatible" : "blocked";
        else port.removeAttribute("data-target");
        port.toggleAttribute("data-anchor", wiring !== undefined && key === pinKey(wiring.anchor));
        if (target && wiring?.snapped && pinKey(wiring.snapped.pin) === key) port.dataset.snapped = "true";
        else port.removeAttribute("data-snapped");
      }
    }
    root.toggleAttribute("data-wiring", wiring !== undefined);
    if (!wiring) {
      pending.remove();
      return;
    }
    const { anchor, direction, end, snapped } = wiring;
    const start = locate(anchor, positions);
    // A valid target pulls the wire onto its pin. A rejected one leaves the wire on the pointer.
    const tip = snapped?.reason === null ? locate(snapped.pin, positions) : end;
    pending.setAttribute("d", direction === "output" ? wirePath(start, tip) : wirePath(tip, start));
    overlay.append(pending);
  }

  function drawPressed(selection: Selection | undefined, interaction: Interaction) {
    const anchor = interaction.kind === "wiring" ? pinKey(interaction.anchor) : undefined;
    const selectedIds = new Set(selectedComponents(selection));
    const selectedWire = selection?.kind === "wire" ? wireKey(selection.wire) : undefined;
    for (const { part, handle, pins } of parts) {
      handle.setAttribute("aria-pressed", String(selectedIds.has(part.id)));
      for (const { descriptor: { id: pin }, port } of pins) port.setAttribute("aria-pressed", String(pinKey({ component: part.id, pin }) === anchor));
    }
    for (const { wire, group } of routes.values()) group.setAttribute("aria-pressed", String(wireKey(wire) === selectedWire));
  }

  function hitAtElement(target: EventTarget | null): CanvasHit {
    const element = target instanceof Element ? target : null;
    const group = element?.closest<SVGGElement>("[data-component]");
    const id = group?.dataset.component;
    if (group && id !== undefined) {
      const port = element!.closest<SVGElement>("[data-pin]");
      if (port) return { kind: "pin", pin: { component: id, pin: port.dataset.pin! } };
      const area = element!.closest(".input-switch") ? "switch" : element!.matches(".component-handle") ? "body" : "other";
      return { kind: "component", id, area };
    }
    const key = element?.closest<SVGGElement>("[data-wire-to]")?.dataset.wireTo;
    const route = key === undefined ? undefined : [...routes.values()].find(({ wire }) => wireKey(wire) === key);
    return route ? { kind: "wire", wire: route.wire } : { kind: "canvas" };
  }

  return {
    element: root,
    movePreview,
    showSelectionBox(box) {
      if (!box) {
        selectionBox.remove();
        return;
      }
      for (const key of ["x", "y", "width", "height"] as const) selectionBox.setAttribute(key, String(box[key]));
      overlay.append(selectionBox);
    },
    contentBounds(ids) {
      if (!ids) return symbolLayer.getBBox();
      // A group's box leaves out its own position.
      return boxAround(ids.flatMap((id) => {
        const drawn = partsById.get(id);
        if (!drawn?.at) return [];
        const { x, y, width, height } = drawn.group.getBBox();
        return [{ x: x + drawn.at.x, y: y + drawn.at.y, width, height }];
      }));
    },
    setView({ x, y, width, height, scale }) {
      root.setAttribute("viewBox", `${-x / scale} ${-y / scale} ${width / scale} ${height / scale}`);
      root.style.width = `${width}px`;
      root.style.height = `${height}px`;
      const spacing = 24 * scale * 2 ** -Math.floor(Math.log2(scale));
      root.style.setProperty("--origin-x", `${x}px`);
      root.style.setProperty("--origin-y", `${y}px`);
      root.style.setProperty("--spacing-grid", `${spacing}px`);
      root.style.setProperty("--grid-position", `${x - spacing / 2}px ${y - spacing / 2}px`);
    },
    render(state) {
      const { draft, definitions, levels, interaction, selection, simulationProblem } = state;
      const pinsChanged = definitions !== last?.definitions;
      const structure = pinsChanged || draft.netlist !== last?.draft.netlist;
      if (structure) reconcile(draft.netlist, definitions, simulationProblem !== undefined);
      if (structure || draft.positions !== last?.draft.positions) {
        reposition(draft.positions, pinsChanged || (structure && Boolean(simulationProblem || last?.simulationProblem)));
      }
      if (structure || levels !== last?.levels) paint(levels);
      if (structure || interaction !== last?.interaction || draft.positions !== last?.draft.positions) {
        drawInteraction(interaction, draft.positions);
      }
      if (structure || selection !== last?.selection || interaction !== last?.interaction) drawPressed(selection, interaction);
      last = state;
    },
    toCanvas(clientX, clientY) {
      const { x, y } = new DOMPoint(clientX, clientY).matrixTransform(root.getScreenCTM()!.inverse());
      return { x: Math.round(x), y: Math.round(y) };
    },
    hitAt: (event) => hitAtElement(event.target),
    hitAtPoint: (clientX, clientY) => hitAtElement(document.elementFromPoint(clientX, clientY)),
    focus(target: FocusTarget) {
      if (target.kind === "canvas") root.focus({ preventScroll: true });
      else if (target.kind === "component") partsById.get(target.id)?.handle.focus();
      else if (target.kind === "input") partsById.get(target.id)?.toggle?.focus();
      else {
        // Firefox can scroll to the SVG group origin when a new wire receives focus.
        // Keep the endpoints where the user just connected them.
        const route = [...routes.values()].find(({ wire }) => wireKey(wire) === wireKey(target.wire));
        route?.group.focus({ preventScroll: true });
      }
    },
    dispose: () => visibility.disconnect(),
  };
}
