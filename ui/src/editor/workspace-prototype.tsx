// Throwaway prototype: compare library, canvas and simulation first via ?variant=A/B/C.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createWorkerEngine } from "./engine/worker-engine";
import { componentValue, createEditorModel, canRunClock } from "./model/editor-model";
import type { Draft } from "./model/circuit-edits";
import type { Point } from "./model/layout";
import { useWorkspaceNavigation } from "./workspace/use-workspace-navigation";
import { EditorContext } from "./components/editor-context";
import { CircuitCanvas } from "./components/circuit-canvas";
import { RenameField } from "./components/rename-field";
import { SelectionActions } from "./components/selection-actions";
import { CanvasHint } from "./components/canvas-hint";
import { choices } from "./components/component-picker";
import "./editor.css";
import "./workspace-prototype.css";

const demo: Draft = {
  netlist: {
    components: [
      { type: "INPUT", id: "A", initial: 1 },
      { type: "INPUT", id: "B", initial: 0 },
      { type: "INPUT", id: "Cin", initial: 1 },
      { type: "XOR", id: "P" },
      { type: "XOR", id: "S" },
      { type: "AND", id: "G" },
      { type: "AND", id: "H" },
      { type: "OR", id: "C" },
      { type: "OUTPUT", id: "Sum" },
      { type: "OUTPUT", id: "Cout" },
    ],
    wires: [
      ["A", "P", "a"],
      ["B", "P", "b"],
      ["A", "G", "a"],
      ["B", "G", "b"],
      ["P", "S", "a"],
      ["Cin", "S", "b"],
      ["P", "H", "a"],
      ["Cin", "H", "b"],
      ["H", "C", "a"],
      ["G", "C", "b"],
      ["S", "Sum", "in"],
      ["C", "Cout", "in"],
    ].map(([source, target, pin]) => ({
      from: { component: source, pin: "out" },
      to: { component: target, pin },
    })),
  },
  positions: new Map(
    Object.entries({
      A: [160, 224],
      B: [160, 448],
      Cin: [360, 336],
      P: [360, 224],
      G: [360, 548],
      S: [560, 224],
      H: [560, 416],
      C: [744, 504],
      Sum: [920, 224],
      Cout: [920, 504],
    }).map(([id, [x, y]]) => [id, { x, y }]),
  ),
};
const model = createEditorModel(createWorkerEngine());
const layouts = ["Library", "Focus", "Monitor"];
const paths = {
  undo: "M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12",
  redo: "m15 5 5 5-5 5m5-5H10a6 6 0 0 0 0 12",
  reset: "M4 10a8 8 0 1 1 1 7M4 4v6h6",
  fit: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  search: "M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
  left: "m15 6-6 6 6 6",
  right: "m9 6 6 6-6 6",
  close: "m6 6 12 12M6 18 18 6",
  library: "M3 3h18v18H3zM10 3v18",
  pulse: "M2 12h5V5h9v14h6",
  hand: "M7 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-12 5l-5-7q0-3 3-1l2 2z",
  select: "M5 3 20 13l-7 1-4 7z",
};
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={paths[name]} />
    </svg>
  );
}
function PrototypeSwitcher({ variant, change }: { variant: number; change: (n: number) => void }) {
  return (
    <nav className="switcher" aria-label="Prototype layout">
      <button aria-label="Previous layout" onClick={() => change(-1)}>
        <Icon name="left" />
      </button>
      <b aria-live="polite">
        {"ABC"[variant]} · {layouts[variant]}
      </b>
      <button aria-label="Next layout" onClick={() => change(1)}>
        <Icon name="right" />
      </button>
    </nav>
  );
}
function Workspace() {
  const state = useSyncExternalStore(model.subscribe, model.getState);
  const { draft, levels, interaction } = state;
  const { components, wires } = draft.netlist;
  const viewport = useRef<HTMLDivElement>(null),
    pointer = useRef<() => Point | undefined>(() => undefined);
  const workspace = useWorkspaceNavigation(model, viewport, undefined, undefined, [], true);
  const [variant, setVariant] = useState(
    Math.max(
      0,
      ["A", "B", "C"].indexOf(
        new URLSearchParams(location.hash.slice(1) || location.search).get("variant") ?? "A",
      ),
    ),
  );
  const [open, setOpen] = useState(false),
    [query, search] = useState(""),
    [hand, pan] = useState(false);
  const [camera, move] = useState({ x: 0, y: 0, z: 1 });
  const drag = useRef<Point | null>(null);
  function change(n: number) {
    const v = (variant + n + 3) % 3;
    const url = new URL(location.href);
    url.searchParams.set("variant", "ABC"[v]);
    if (location.protocol === "file:") location.hash = "variant=" + "ABC"[v];
    else history.replaceState(null, "", url);
    setVariant(v);
    setOpen(false);
    model.closePicker();
    search("");
  }
  function fit() {
    const el = viewport.current!;
    const points = [...model.getState().draft.positions.values()];
    if (!points.length) points.push({ x: 500, y: 350 });
    const xs = points.map((p) => p.x),
      ys = points.map((p) => p.y);
    const l = Math.min(...xs) - 30,
      r = Math.max(...xs) + 138,
      t = Math.min(...ys) - 70,
      b = Math.max(...ys) + 65;
    const margin = el.clientWidth > 670 ? 64 : 0;
    const z = Math.min(
      1.5,
      (el.clientWidth - margin * 2) / (r - l),
      Math.max(100, el.clientHeight - 185) / (b - t),
    );
    move({ x: (el.clientWidth - (l + r) * z) / 2, y: (el.clientHeight - (b + t) * z) / 2 - 12, z });
  }
  function zoom(factor: number, x = viewport.current!.clientWidth / 2, y = viewport.current!.clientHeight / 2) {
    move((c) => {
      const z = Math.min(3, Math.max(0.18, c.z * factor));
      return { x: x + ((c.x - x) * z) / c.z, y: y + ((c.y - y) * z) / c.z, z };
    });
  }
  useLayoutEffect(() => {
    const el = viewport.current!,
      observer = new ResizeObserver(fit);
    observer.observe(el);
    function wheel(e: WheelEvent) {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoom(Math.exp(-e.deltaY * 0.002), e.clientX - rect.left, e.clientY - rect.top);
    }
    el.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      el.removeEventListener("wheel", wheel);
    };
  }, []);
  const picking = interaction.kind === "picking";
  const [narrow, setNarrow] = useState(window.innerWidth <= 680);
  useEffect(() => {
    const resize = () => setNarrow(window.innerWidth <= 680);
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const docked = variant === 0 && !open && !narrow;
  useEffect(() => {
    if (picking) {
      search("");
      document.querySelector<HTMLInputElement>(".library input")?.focus();
    }
  }, [picking]);
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (e.key === "Escape") {
        if (variant !== 0) setOpen(false);
        search("");
        pan(false);
        model.backOut();
        return;
      }
      if (e.target instanceof HTMLInputElement || e.defaultPrevented) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        void (e.shiftKey ? model.redo() : model.undo());
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") change(e.key === "ArrowRight" ? 1 : -1);
      if (e.key.toLowerCase() === "a") {
        e.preventDefault();
        add();
      }
      if (e.key.toLowerCase() === "f") fit();
      if (e.key.toLowerCase() === "r") void model.resetSimulation();
      if (e.key === "Delete" || e.key === "Backspace") void model.removeSelection();
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  function center() {
    return {
      x: (viewport.current!.clientWidth / 2 - camera.x) / camera.z,
      y: (viewport.current!.clientHeight / 2 - camera.y) / camera.z,
    };
  }
  function add() {
    pan(false);
    search("");
    model.openPickerNear({ pointer: pointer.current(), viewCenter: center() });
  }
  function place(kind: (typeof choices)[number]["kind"]) {
    if (!picking) model.openPickerNear({ viewCenter: center() });
    void model.place(kind).then(fit);
    if (variant !== 0) setOpen(false);
    search("");
    pan(false);
  }
  const groups = [
    ["Ports", "INPUT", "OUTPUT"],
    ["Logic gates", "AND", "OR", "NOT", "XOR", "NAND", "NOR"],
    ["Sequential", "CLOCK", "DFF"],
  ];
  const filtered = choices.filter((c) =>
    (c.label + " " + c.kind).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const library = (
    <aside className="library">
      <div className="row">
        <strong>Components</strong>
        <button
          aria-label="Close library"
          onClick={() => {
            model.closePicker();
            setOpen(docked);
            search("");
          }}
        >
          <Icon name="close" />
        </button>
      </div>
      <label className="search">
        <Icon name="search" />
        <input
          aria-label="Search components"
          autoFocus={picking}
          value={query}
          placeholder="Search components"
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && filtered.length) place(filtered[0].kind);
          }}
        />
      </label>
      {!filtered.length && <p>No components found</p>}
      {groups.map(([name, ...kinds]) => {
        const items = filtered.filter((c) => kinds.includes(c.kind));
        return (
          items.length > 0 && (
            <section key={name}>
              <h3>{name}</h3>
              {items.map((c) => (
                <button key={c.kind} onClick={() => place(c.kind)}>
                  <svg
                    width="22"
                    height="16"
                    viewBox="0 0 20 14"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    fill="none"
                  >
                    {c.icon}
                  </svg>
                  {c.label}
                </button>
              ))}
            </section>
          )
        );
      })}
    </aside>
  );
  const signals = (
    <section className="signals">
      {["INPUT", "OUTPUT"].map((type) => (
        <div key={type}>
          <h3>{type === "INPUT" ? "Inputs" : "Outputs"}</h3>
          {components.map(
            (part, i) =>
              part.type === type && (
                <button key={part.id} disabled={type === "OUTPUT"} onClick={() => void model.toggleInput(part.id)}>
                  {part.id}
                  <b data-bit={componentValue(levels, part, i)}>{componentValue(levels, part, i)}</b>
                </button>
              ),
          )}
        </div>
      ))}
    </section>
  );
  const simulation = (
    <div className="sim row">
      <Icon name="pulse" />
      Live
      {canRunClock(state) && (
        <>
          <button onClick={state.playing ? model.pauseClock : model.playClock}>
            {state.playing ? "Pause" : "Play"}
          </button>
          <button disabled={state.playing} onClick={() => void model.stepClock()}>
            Step
          </button>
        </>
      )}
      <button aria-label="Reset simulation" title="Reset simulation" onClick={() => void model.resetSimulation()}>
        <Icon name="reset" />
      </button>
    </div>
  );
  const tools = (
    <div className="tools row">
      <button aria-label="Select" title="Select" aria-pressed={!hand} onClick={() => pan(false)}>
        <Icon name="select" />
      </button>
      <button aria-label="Pan" title="Pan" aria-pressed={hand} onClick={() => pan(true)}>
        <Icon name="hand" />
      </button>
      <button aria-label="Add component" title="Add component (A)" onClick={add}>
        <Icon name="plus" />
      </button>
    </div>
  );
  const view = (
    <div className="zoom row">
      <button aria-label="Zoom out" onClick={() => zoom(0.82)}>
        <Icon name="minus" />
      </button>
      <button title="Actual size" onClick={() => zoom(1 / camera.z)}>
        {Math.round(camera.z * 100)}%
      </button>
      <button aria-label="Zoom in" onClick={() => zoom(1 / 0.82)}>
        <Icon name="plus" />
      </button>
      <button aria-label="Fit circuit" title="Fit circuit (F)" onClick={fit}>
        <Icon name="fit" />
      </button>
    </div>
  );
  const grid = (camera.z < 0.5 ? 72 : camera.z < 0.8 ? 48 : 24) * camera.z;
  const board = (
    <div
      ref={viewport}
      className="board"
      data-pan={hand}
      style={{
        backgroundPosition: camera.x + "px " + camera.y + "px",
        backgroundSize: `${grid}px ${grid}px`,
      }}
      onPointerDownCapture={(e) => {
        if ((e.target as Element).closest("button,input,form")) return;
        if (
          hand ||
          e.button === 1 ||
          e.target === viewport.current ||
          ((e.target as Element).id === "circuit" && e.pointerType === "touch")
        ) {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX - camera.x, y: e.clientY - camera.y };
        } else {
          if (variant !== 0) setOpen(false);
          model.closePicker();
        }
      }}
      onPointerMove={(e) => {
        if (drag.current) move({ ...camera, x: e.clientX - drag.current.x, y: e.clientY - drag.current.y });
      }}
      onLostPointerCapture={() => (drag.current = null)}
    >
      <div
        className="sheet"
        style={{ transform: "translate(" + camera.x + "px," + camera.y + "px) scale(" + camera.z + ")" }}
      >
        <CircuitCanvas />
        <RenameField />
        <SelectionActions />
        <CanvasHint />
      </div>
    </div>
  );
  return (
    <EditorContext value={{ model, workspace, viewport, pointer }}>
      <main className={"prototype " + "ABC"[variant]}>
        <header className="row">
          <span className="brand">
            <Icon name="pulse" />
          </span>
          <strong>Full adder</strong>
          <small>Unsaved</small>
          <button title="Undo" aria-label="Undo" disabled={!state.canUndo} onClick={() => void model.undo()}>
            <Icon name="undo" />
          </button>
          <button title="Redo" aria-label="Redo" disabled={!state.canRedo} onClick={() => void model.redo()}>
            <Icon name="redo" />
          </button>
          <div className="space" />
          {variant === 0 && <div className="mobileSim">{simulation}</div>}
          {variant === 1 ? (
            simulation
          ) : (
            <span className="count">
              {components.length} components　{wires.length} wires
            </span>
          )}
          <button
            aria-label="Toggle library"
            title="Components"
            onClick={() => {
              if (narrow && variant === 0) {
                if (picking) model.closePicker();
                else add();
                return;
              }
              model.closePicker();
              setOpen(!open);
              search("");
            }}
          >
            <Icon name="library" />
          </button>
        </header>
        <div className="work">
          {variant === 0 && !open && <div className="dock">{library}</div>}
          <div className="stage">
            {board}
            {variant !== 2 && signals}
            {tools}
            {view}
            {variant === 0 && simulation}
            {((variant !== 0 && open) || (picking && !docked)) && (
              <div className="popup" key={String(picking)}>
                {library}
              </div>
            )}
          </div>
          {variant === 2 && (
            <aside className="monitor">
              <strong>Signal monitor</strong>
              {signals}
              {simulation}
            </aside>
          )}
        </div>
        {import.meta.env.MODE === "prototype" && <PrototypeSwitcher variant={variant} change={change} />}
      </main>
    </EditorContext>
  );
}
void model.openDraft(demo).then(() => createRoot(document.getElementById("root")!).render(<Workspace />));
