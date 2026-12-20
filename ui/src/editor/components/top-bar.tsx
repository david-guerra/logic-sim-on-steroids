import { useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SimulationControls } from "./canvas-tools";
import { useEditor, useEditorView } from "./editor-context";
import { MOD_KEY } from "./keys";
import { WorkspaceDialog } from "./workspace-dialog";
import { WorkspaceIcon } from "./workspace-icon";

const button = "h-8 gap-1.5 px-2 text-xs has-[>svg]:px-2 max-sm:h-11 aria-expanded:bg-accent";
const barButton = `${button} max-sm:has-[>svg]:w-11`;
const actionButton = `${button} max-sm:justify-start`;

/**
 * The circuit's name and save state, Undo and Redo, then the simulation, Signals, and the workspace. On a phone the
 * simulation controls float over the canvas instead, so the header keeps to one row.
 */
export function TopBar({ simulation, signalsOpen, onToggleSignals }: {
  simulation: boolean;
  signalsOpen: boolean;
  onToggleSignals(): void;
}) {
  const { model, workspace: { active, companion, saved, isActiveDirty } } = useEditorView();
  const canUndo = useEditor((state) => state.canUndo);
  const canRedo = useEditor((state) => state.canRedo);
  const components = useEditor((state) => state.draft.netlist.components);
  const dirty = useSyncExternalStore(model.subscribe, isActiveDirty);
  const status = active.conflict ? "Save conflict" : dirty ? "Unsaved changes" : saved ? "Saved" : "Unsaved draft";
  const name = saved?.name ?? active.conflict?.name ?? (active.exampleNetlist ? "Half adder" : "Untitled circuit");
  return (
    <header className="flex h-[54px] items-center gap-3 border-b bg-chrome px-4 max-sm:gap-0 max-sm:px-1">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--highlight)] text-background max-sm:hidden">
        <WorkspaceIcon name="pulse" />
      </span>
      <div className="min-w-0 border-r pr-4 max-sm:px-1 sm:min-w-36">
        <h1 className="truncate text-sm font-semibold tracking-tight max-sm:text-xs" title={name}>{name}</h1>
        <p role="status" title={saved && !dirty ? `Saved revision ${saved.revision}` : undefined}
          className={`text-xs max-[360px]:text-[11px] ${active.conflict ? "font-semibold text-[var(--error-text)]" : "text-muted-foreground"}`}>
          {status}
        </p>
      </div>
      <nav className="flex flex-1 items-center gap-1 max-sm:gap-0" aria-label="Editor">
        <Button variant="ghost" className={barButton} disabled={!canUndo} aria-keyshortcuts="Control+Z Meta+Z"
          title={`Undo (${MOD_KEY}+Z)`} onClick={() => void model.undo()}>
          <WorkspaceIcon name="undo" /><span className="max-sm:sr-only">Undo</span>
        </Button>
        <Button variant="ghost" className={barButton} disabled={!canRedo} aria-keyshortcuts="Shift+Control+Z Shift+Meta+Z"
          title={`Redo (Shift+${MOD_KEY}+Z)`} onClick={() => void model.redo()}>
          <WorkspaceIcon name="redo" /><span className="max-sm:sr-only">Redo</span>
        </Button>
        <div className="flex-1" />
        {simulation && <SimulationControls className="border-r pr-2" />}
        <Button variant="ghost" className={`${barButton} aria-pressed:bg-action-tint aria-pressed:text-action`} id="signals-toggle" aria-pressed={signalsOpen}
          aria-controls="signals" title="Signals" onClick={onToggleSignals}>
          <WorkspaceIcon name="signals" /><span className="max-sm:sr-only">Signals</span>
        </Button>
        <WorkspaceActions>
          {companion && components.some(({ type }) => type === "SUBCIRCUIT") && (
            <Button variant="ghost" className={actionButton} id="refresh-subcircuits"
              title="Load the latest saved subcircuit definitions"
              onClick={() => void model.refreshSubcircuits(companion.resolveSubcircuits, saved?.id)}>
              <WorkspaceIcon name="refresh" /><span className="sm:max-md:sr-only">Refresh subcircuits</span>
            </Button>
          )}
          <a href="./index.html" className="rounded-md max-sm:flex max-sm:h-11 max-sm:items-center px-2 py-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
            Setup
          </a>
        </WorkspaceActions>
        <WorkspaceDialog buttonClassName="h-8 px-3 text-xs shadow-none max-sm:h-11 max-sm:px-2" />
      </nav>
    </header>
  );
}

function WorkspaceActions({ children }: { children: ReactNode }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const more = useRef<HTMLButtonElement>(null);
  function closeMore() {
    if (!moreOpen) return;
    setMoreOpen(false);
    more.current?.focus();
  }
  return (
    <div className="relative" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setMoreOpen(false);
    }} onKeyDown={(event) => {
      if (moreOpen && event.key === "Escape") {
        event.stopPropagation();
        closeMore();
      }
    }}>
      <Button ref={more} variant="ghost" className="size-11 sm:hidden" aria-label="More actions"
        title="More actions" aria-expanded={moreOpen} aria-controls="workspace-actions"
        onClick={(event) => { event.currentTarget.focus(); setMoreOpen(!moreOpen); }}>
        <WorkspaceIcon name="more" />
      </Button>
      <div id="workspace-actions" onClick={closeMore}
        className={`sm:flex sm:items-center sm:gap-1 max-sm:absolute max-sm:right-0 max-sm:top-full max-sm:z-30 max-sm:rounded-lg max-sm:border max-sm:bg-popover max-sm:p-1 max-sm:shadow-float ${moreOpen ? "max-sm:grid" : "max-sm:hidden"}`}>
        {children}
      </div>
    </div>
  );
}
