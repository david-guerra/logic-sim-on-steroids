import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { canRunClock } from "../model/editor-model";
import { openPickerHere, useEditor, useEditorView } from "./editor-context";
import { MOD_KEY } from "./keys";
import { WorkspaceDialog } from "./workspace-dialog";

const barButton = "h-7 gap-2 rounded-md border-border px-2.5 pr-1.5 text-xs font-medium shadow-none "
  + "hover:border-border-strong aria-expanded:border-border-strong aria-expanded:bg-accent";

/** Global controls stay compact so the canvas keeps the focus. */
export function TopBar({ shortcutsOpen, onToggleShortcuts }: { shortcutsOpen: boolean; onToggleShortcuts(): void }) {
  const view = useEditorView();
  const canUndo = useEditor((state) => state.canUndo);
  const canRedo = useEditor((state) => state.canRedo);
  const { components } = useEditor((state) => state.draft.netlist);
  const hasSimulationProblem = useEditor((state) => state.simulationProblem !== undefined);
  const canClock = useEditor(canRunClock);
  const playing = useEditor((state) => state.playing);
  const { companion, saved } = view.workspace;
  return (
    <header className="flex min-h-11 items-center justify-between gap-x-4 gap-y-2 border-b bg-background px-4">
      <h1 className="m-0 text-[13px] font-semibold tracking-[-.01em]">Circuit editor</h1>
      <nav className="flex flex-wrap items-center justify-end gap-1.5" aria-label="Editor">
        <Button
          variant="outline" className={barButton} id="add-component" aria-haspopup="menu"
          aria-controls="component-picker" aria-keyshortcuts="A" onClick={() => openPickerHere(view)}
        >
          Add component <Kbd className="max-sm:hidden">A</Kbd>
        </Button>
        <Button
          variant="outline" className={barButton} disabled={!canUndo} aria-keyshortcuts="Control+Z Meta+Z"
          title={`Undo (${MOD_KEY}+Z)`} onClick={() => void view.model.undo()}
        >
          Undo
        </Button>
        <Button
          variant="outline" className={barButton} disabled={!canRedo} aria-keyshortcuts="Shift+Control+Z Shift+Meta+Z"
          title={`Redo (Shift+${MOD_KEY}+Z)`} onClick={() => void view.model.redo()}
        >
          Redo
        </Button>
        <Button
          variant="outline" className={barButton} id="step-clock" aria-keyshortcuts="C"
          disabled={!canClock || playing} onClick={() => void view.model.stepClock()}
        >
          Step clock <Kbd className="max-sm:hidden">C</Kbd>
        </Button>
        <Button
          variant="outline" className={`${barButton} w-14 px-0${playing ? " border-border-strong bg-accent" : ""}`}
          id="clock-playback" disabled={!canClock}
          onClick={playing ? view.model.pauseClock : view.model.playClock}
        >
          {playing ? "Pause" : "Play"}
        </Button>
        <Button
          variant="outline" className={barButton} id="reset-simulation" aria-keyshortcuts="R"
          disabled={hasSimulationProblem || components.length === 0} onClick={() => void view.model.resetSimulation()}
        >
          Reset simulation <Kbd className="max-sm:hidden">R</Kbd>
        </Button>
        {companion && components.some(({ type }) => type === "SUBCIRCUIT") && (
          <Button
            variant="outline" className={barButton} id="refresh-subcircuits"
            title="Load the latest saved subcircuit definitions"
            onClick={() => void view.model.refreshSubcircuits(companion.resolveSubcircuits, saved?.id ?? view.recoveredBase?.id)}
          >
            Refresh subcircuits
          </Button>
        )}
        <Button
          variant="outline" className={barButton} id="shortcuts-toggle" aria-expanded={shortcutsOpen}
          aria-controls="shortcuts" aria-keyshortcuts="?" onClick={onToggleShortcuts}
        >
          Shortcuts <Kbd className="max-sm:hidden">?</Kbd>
        </Button>
        <WorkspaceDialog buttonClassName={barButton} />
        <a
          href="./index.html"
          className="px-1.5 text-xs text-muted-foreground no-underline hover:text-foreground hover:underline hover:underline-offset-[.2em]"
        >
          Setup
        </a>
      </nav>
    </header>
  );
}
