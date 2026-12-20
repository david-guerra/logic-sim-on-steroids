// Compare three directions on the same live draft via ?variant=A, B or C.
import { useEffect, useRef, useState } from "react";
import traffic from "../../../examples/traffic-light/Traffic Light.json";
import { useEditorShortcuts } from "./components/editor-app";
import { WorkspaceIcon } from "./components/workspace-icon";
import { SignalStrip } from "./components/signal-strip";
import { CanvasTools, SimulationControls, ZoomControls } from "./components/canvas-tools";
import { ShortcutsPanel } from "./components/shortcuts-panel";
import { ComponentPicker } from "./components/component-picker";
import { choices, groups } from "./components/component-choices";
import { createRoot } from "react-dom/client";
import { createWorkerEngine } from "./engine/worker-engine";
import { createEditorModel } from "./model/editor-model";
import type { Draft } from "./model/circuit-edits";
import type { Point } from "./model/layout";
import { useWorkspaceNavigation } from "./workspace/use-workspace-navigation";
import { EditorContext, useEditor, useEditorView } from "./components/editor-context";
import { CircuitCanvas } from "./components/circuit-canvas";
import { RenameField } from "./components/rename-field";
import { SelectionActions } from "./components/selection-actions";
import { CanvasHint } from "./components/canvas-hint";
import { Schematic, iec } from "./schematic-prototype";
import "./editor.css";
import "./workspace-prototype.css";

// Start phones with a folded drawing. Resizing later preserves any moved parts.
const portrait = matchMedia("(max-width: 600px)").matches;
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
    Object.entries(portrait ? {
      A: [20, 71], B: [20, 203], Cin: [20, 360],
      G: [185, 80], P: [185, 194], S: [185, 307], H: [185, 413], C: [185, 546],
      Sum: [350, 307], Cout: [350, 546],
    } : {
      A: [160, 215],
      B: [160, 336],
      Cin: [360, 336],
      P: [360, 224],
      G: [360, 512],
      S: [560, 233],
      H: [560, 416],
      C: [744, 464],
      Sum: [920, 233],
      Cout: [920, 464],
    }).map(([id, [x, y]]) => [id, { x, y }]),
  ),
};
declare const __DENSE_SHEET__: typeof traffic;
// Make space for the feedback paths without changing the saved example.
const lights = fromFile(traffic);
for (const [id, x, y] of [
  ["Clock", 40, 254], ["Bit1", 205, 145], ["Bit0", 205, 355],
  ["NotBit1", 405, 145], ["NotBit0", 405, 355], ["NextBit0", 405, 485],
  ["IsGreen", 590, 165], ["IsYellow", 590, 346], ["IsRed", 770, 260],
  ["Count1", 943, 64], ["Green", 943, 165], ["Red", 943, 260],
  ["Yellow", 943, 346], ["Count0", 943, 458],
] as const) lights.positions.set(id, { x, y });

const samples = {
  "Full adder": demo,
  "Traffic light": lights,
  "Dense sheet": fromFile(__DENSE_SHEET__),
};
function fromFile({ netlist, positions }: typeof traffic): Draft {
  return { netlist: netlist as Draft["netlist"], positions: new Map(Object.entries(positions)) };
}

const designs = ["Modern Logisim", "Precision CAD", "Live Schematic"];
const query = new URLSearchParams(location.hash.slice(1) || location.search);
const model = createEditorModel(createWorkerEngine());

function Parts({ cad }: { cad: boolean }) {
  const { model, workspace: { camera } } = useEditorView();
  const placing = useEditor(s => s.interaction.kind === "placing" ? s.interaction.part.type : null);
  return <aside aria-label="Components">
    {groups.map(group => <section key={group}>
      <h2>{group}</h2>
      {choices.filter(c => c.group === group).map(({ kind, label, icon }) =>
        <button key={kind} aria-label={label} aria-pressed={placing === kind} title={label}
          onClick={() => {
            camera.setHand(false);
            if (placing === kind) model.backOut();
            else void model.place(kind, camera.capture().center);
          }}>
          <svg width="26" height="19" viewBox="0 0 20 14" stroke="currentColor" fill="none" strokeWidth="1.25">
            {cad && iec[kind] ? <>
              <rect x="2" y="1" width="14" height="12"/>
              <text x="9" y="10" textAnchor="middle" fontSize="8" fill="currentColor" stroke="none">{iec[kind]}</text>
              {kind.startsWith("N") && <circle cx="18" cy="7" r="1.7"/>}
            </> : icon}
          </svg>
          <span>{kind === "DFF" ? "DFF" : label}</span>
        </button>)}
    </section>)}
  </aside>;
}

function History() {
  const undo = useEditor(s => s.canUndo);
  const redo = useEditor(s => s.canRedo);
  return <div className="history">
    <button title="Undo" aria-label="Undo" disabled={!undo} onClick={() => void model.undo()}><WorkspaceIcon name="undo"/></button>
    <button title="Redo" aria-label="Redo" disabled={!redo} onClick={() => void model.redo()}><WorkspaceIcon name="redo"/></button>
  </div>;
}

function Readout() {
  const { components, wires } = useEditor(s => s.draft.netlist);
  const placing = useEditor(s => s.interaction.kind === "placing");
  const error = useEditor(s => s.simulationProblem || s.simulationError);
  return <div id="status" role="status">{error || (placing
    ? <button onClick={() => model.backOut()}>Cancel placement ×</button>
    : <>{components.length} parts · {wires.length} wires</>)}</div>;
}

function PrototypeSwitcher({ index, choose }: { index: number; choose: (value: number) => void }) {
  useEffect(() => {
    function cycle(e: KeyboardEvent) {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey ||
        !(e.target === document.body || (e.target as Element).closest(".compare"))) return;
      if (e.key === "ArrowRight") choose((index + 1) % 3);
      if (e.key === "ArrowLeft") choose((index + 2) % 3);
    }
    window.addEventListener("keydown", cycle);
    return () => window.removeEventListener("keydown", cycle);
  }, [index, choose]);
  return <nav className="compare" aria-label="Compare designs">
    <button aria-label="Previous design" onClick={() => choose((index + 2) % 3)}>‹</button>
    <b aria-live="polite">{"ABC"[index]} · {designs[index]}</b>
    <button aria-label="Next design" onClick={() => choose((index + 1) % 3)}>›</button>
  </nav>;
}

function Workspace() {
  const viewport = useRef<HTMLDivElement>(null);
  const pointer = useRef<() => Point | undefined>(() => undefined);
  const workspace = useWorkspaceNavigation(model, viewport, undefined, undefined, [], false);
  const view = { model, viewport, pointer, workspace };
  const [help, setHelp] = useState(false);
  const [index, setIndex] = useState(Math.max(0, ["A","B","C"].indexOf(query.get("variant") || "")));
  const [sample, setSample] = useState<keyof typeof samples>("Full adder");
  useEditorShortcuts(view, help, setHelp);
  // Fit only when changing circuits so a comparison keeps the same close-up.
  useEffect(() => {
    const { camera } = workspace;
    camera.restore();
    if (sample === "Dense sheet" && portrait) camera.restore({ center: { x: 412, y: 145 }, scale: (window.innerWidth - 24) / 800 });
    else if (camera.zoomLevel() > 1.15) camera.zoom(1.15);
  }, [workspace.camera, sample]);

  function choose(i: number) {
    query.set("variant", "ABC"[i]);
    history.replaceState(null, "", (location.protocol === "file:" ? "#" : "?") + query);
    setIndex(i);
  }

  return <EditorContext value={view}>
    <main className="study" data-design={"ABC"[index]}>
      <header>
        <svg className="mark" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <path fill="none" stroke="currentColor" strokeWidth="3" d="M1 22h7V6h12v16h7M1 14h26"/>
        </svg>
        <label className="sample">
          <select aria-label="Example circuit" value={sample} onChange={async event => {
            const next = event.target.value as keyof typeof samples;
            workspace.camera.setHand(false);
            samples[sample] = model.getState().draft;
            await model.openDraft(samples[next]);
            setSample(next);
          }}>
            {Object.keys(samples).map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <History/>
        <SimulationControls/>
        <button id="shortcuts-toggle" aria-label="Keyboard shortcuts" title="Shortcuts (?)"
          onClick={() => setHelp(!help)}><WorkspaceIcon name="help"/></button>
      </header>
      <ShortcutsPanel open={help}/>
      <div className="instruments">
        <CanvasTools libraryOpen={false} onCloseLibrary={() => {}} onAdd={() => {
          workspace.camera.setHand(false);
          model.openPicker(workspace.camera.capture().center);
        }}/>
      </div>
      <Parts cad={index === 1}/>
      <SignalStrip/>
      <div className="drawing">
        <div ref={viewport} id="canvas-scroll" className="absolute inset-0 overflow-hidden"><CircuitCanvas/></div>
        <ComponentPicker/><SelectionActions/><RenameField/><CanvasHint/>
      </div>
      <footer>
        <Readout/>
        <Schematic key={sample} live={index === 2} sample={sample === "Full adder" && portrait ? "Portrait adder" : sample}/>
        <PrototypeSwitcher index={index} choose={choose}/>
        <ZoomControls/>
      </footer>
    </main>
  </EditorContext>;
}

void model.openDraft(demo).then(() => createRoot(document.getElementById("root")!).render(<Workspace/>));
