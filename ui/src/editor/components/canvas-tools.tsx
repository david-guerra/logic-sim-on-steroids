import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { canRunClock } from "../model/editor-model";
import { openPickerHere, useEditor, useEditorView } from "./editor-context";
import { WorkspaceIcon } from "./workspace-icon";

export function AddComponent() {
  const view = useEditorView();
  const picking = useEditor((state) => state.interaction.kind === "picking");
  return (
    <Button variant="outline" size="icon-lg" id="add-component" aria-label="Add component" title="Add component (A)"
      aria-haspopup="menu" aria-expanded={picking} aria-controls="component-picker" aria-keyshortcuts="A"
      className="mx-3 self-center rounded-xl bg-chrome max-sm:row-start-2 max-sm:mb-3 max-sm:size-11"
      onClick={() => openPickerHere(view)}>
      <WorkspaceIcon name="add" />
    </Button>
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
