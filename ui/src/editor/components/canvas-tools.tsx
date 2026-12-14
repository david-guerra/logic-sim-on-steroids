import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { canRunClock } from "../model/editor-model";
import { openPickerHere, useEditor, useEditorView } from "./editor-context";
import { WorkspaceIcon } from "./workspace-icon";

export function CanvasTools() {
  const view = useEditorView();
  const { camera } = view.workspace;
  const hand = useSyncExternalStore(camera.subscribe, camera.isHand);
  const picking = useEditor((state) => state.interaction.kind === "picking");
  const placing = useEditor((state) => state.interaction.kind === "placing");
  const select = !hand && !placing && !picking;
  function switchTool(pan: boolean) {
    if (placing || view.model.getState().interaction.kind === "wiring") view.model.backOut();
    camera.setHand(pan);
    view.model.focusCanvas();
  }
  return (
    <div role="group" aria-label="Canvas tools"
      className="mx-3 flex flex-col self-center rounded-xl border bg-chrome p-1 shadow-xs max-sm:row-start-2 max-sm:mb-3 max-sm:flex-row">
      <Button variant={select ? "default" : "ghost"} size="icon-sm" title="Select" aria-label="Select"
        aria-pressed={select} onClick={() => switchTool(false)}><WorkspaceIcon name="select" /></Button>
      <Button variant={hand ? "default" : "ghost"} size="icon-sm" title="Pan" aria-label="Pan"
        aria-pressed={hand} onClick={() => switchTool(true)}><WorkspaceIcon name="hand" /></Button>
      <Button variant={placing || picking ? "default" : "ghost"} size="icon-sm" id="add-component" aria-label="Add component" title="Add component (A)"
        aria-haspopup="menu" aria-expanded={picking} aria-controls="component-picker" aria-keyshortcuts="A"
        onClick={() => openPickerHere(view)}>
        <WorkspaceIcon name="add" />
      </Button>
    </div>
  );
}

export function SimulationControls() {
  const { model } = useEditorView();
  const components = useEditor((state) => state.draft.netlist.components);
  const unavailable = useEditor((state) => state.simulationProblem !== undefined);
  const canClock = useEditor(canRunClock);
  const playing = useEditor((state) => state.playing);
  if (!components.length) return null;
  return (
    <div role="group" aria-label="Simulation" className="flex items-center rounded-xl border bg-chrome p-1 shadow-xs">
      {components.some(({ type }) => type === "CLOCK") && (
        <>
          <Button variant="ghost" size="sm" id="step-clock" aria-keyshortcuts="C" title="Step clock (C)"
            disabled={!canClock || playing} onClick={() => void model.stepClock()}>
            Step clock <Kbd className="max-sm:hidden">C</Kbd>
          </Button>
          <Button variant="ghost" size="sm" className="w-14" id="clock-playback" disabled={!canClock}
            onClick={playing ? model.pauseClock : model.playClock}>
            {playing ? "Pause" : "Play"}
          </Button>
        </>
      )}
      <Button variant="ghost" size="sm" id="reset-simulation" aria-keyshortcuts="R" title="Reset simulation (R)"
        disabled={unavailable} onClick={() => void model.resetSimulation()}>
        <WorkspaceIcon name="reset" /><span className="max-sm:sr-only">Reset simulation</span>
        <Kbd className="max-sm:hidden">R</Kbd>
      </Button>
    </div>
  );
}

export function ZoomControls() {
  const { workspace: { camera } } = useEditorView();
  const scale = useSyncExternalStore(camera.subscribe, camera.zoomLevel);
  return (
    <div role="group" aria-label="Canvas zoom" className="ml-auto flex items-center rounded-xl border bg-chrome p-1 shadow-xs">
      <Button variant="ghost" size="icon-sm" aria-label="Zoom out" title="Zoom out" onClick={() => camera.zoom(scale / 1.25)}>
        <WorkspaceIcon name="minus" />
      </Button>
      <Button variant="ghost" size="sm" className="w-14 font-mono" aria-label="Reset zoom to 100%" title="Reset zoom to 100%"
        onClick={() => camera.zoom(1)}>{Math.round(scale * 100)}%</Button>
      <Button variant="ghost" size="icon-sm" aria-label="Zoom in" title="Zoom in" onClick={() => camera.zoom(scale * 1.25)}>
        <WorkspaceIcon name="add" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="Fit circuit" title="Fit circuit (F)" aria-keyshortcuts="F"
        onClick={() => camera.restore()}><WorkspaceIcon name="fit" /></Button>
    </div>
  );
}
