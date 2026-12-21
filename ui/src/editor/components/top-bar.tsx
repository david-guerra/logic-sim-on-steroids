import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SimulationControls } from "./canvas-tools";
import { useEditor, useEditorView } from "./editor-context";
import { MOD_KEY } from "./keys";
import { WorkspaceDialog } from "./workspace-dialog";
import { WorkspaceIcon } from "./workspace-icon";

const button = "h-8 gap-1.5 px-2 text-xs has-[>svg]:px-2 max-sm:h-11 aria-expanded:bg-accent";
const iconButton = `${button} w-8 max-sm:w-11 shrink-0`;
const menuButton = "h-auto min-h-9 w-full justify-start whitespace-normal px-3 py-2 text-left text-xs max-sm:min-h-11";

/** Circuit actions stay together in the title menu; simulation and Signals keep their own positions. */
export function TopBar({ simulation, signalsOpen, onToggleSignals, onOpenSaved, onShortcuts }: {
  simulation: boolean; signalsOpen: boolean; onToggleSignals(): void; onOpenSaved(): void; onShortcuts(): void;
}) {
  const { model, workspace: { active, companion, saved, isActiveDirty } } = useEditorView();
  const canUndo = useEditor((state) => state.canUndo);
  const canRedo = useEditor((state) => state.canRedo);
  const components = useEditor((state) => state.draft.netlist.components);
  const dirty = useSyncExternalStore(model.subscribe, isActiveDirty);
  const status = active.conflict ? "Save conflict" : dirty ? "Unsaved changes" : saved ? "Saved" : "Unsaved draft";
  const name = saved?.name ?? active.conflict?.name ?? (active.name || (active.exampleNetlist ? "Half adder" : "Untitled circuit"));
  return (
    <WorkspaceDialog>{(actions) => (
      <header className="flex h-[54px] items-center gap-2 border-b bg-background px-3 max-sm:h-auto max-sm:min-h-[98px] max-sm:flex-wrap max-sm:gap-0 max-sm:px-2">
        <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-lg text-action max-sm:size-6 max-sm:mr-1">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M7 5h5a7 7 0 0 1 0 14H7zM2 9h5m-5 6h5m12-3h3" /></svg>
        </span>
        <CircuitMenu title={<><h1 className="truncate text-sm font-semibold tracking-tight max-sm:text-xs" title={name}>{name}</h1>
          <p role="status" title={saved && !dirty ? `Saved revision ${saved.revision}` : undefined}
            className={`truncate text-xs max-[360px]:text-[10px] ${active.conflict ? "font-semibold text-[var(--error-text)]" : "text-muted-foreground"}`}>{status}</p></>}>
          <Button variant="ghost" className={menuButton} disabled={actions.busy} onClick={actions.newCircuit}>New circuit</Button>
          <Button variant="ghost" className={menuButton} disabled={actions.busy} onClick={onOpenSaved}>Open saved circuit</Button>
          <Button variant="ghost" className={menuButton} disabled={actions.busy} onClick={actions.save}>Save circuit <span className="ml-auto text-muted-foreground">{MOD_KEY}+S</span></Button>
          <Button variant="ghost" className={menuButton} disabled={actions.busy} onClick={actions.copy}>Save a copy</Button>
          <div className="my-1 border-t" />
          <Button variant="ghost" id="workspace-toggle" className={menuButton} disabled={actions.busy} onClick={actions.show}>Circuit workspace</Button>
          <a href="./index.html" className="flex min-h-9 items-center rounded-md px-3 py-2 text-xs hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring max-sm:min-h-11">Setup</a>
          <Button variant="ghost" className={menuButton} onClick={onShortcuts}>Editing shortcuts</Button>
          {companion && components.some(({ type }) => type === "SUBCIRCUIT") && <Button variant="ghost" className={menuButton} id="refresh-subcircuits"
            disabled={actions.busy} title="Load the latest saved subcircuit definitions"
            onClick={() => void model.refreshSubcircuits(companion.resolveSubcircuits, saved?.id)}>Refresh subcircuits</Button>}
        </CircuitMenu>
        <Button variant="ghost" className={`${button} shrink-0 max-sm:w-11 max-sm:px-0`} aria-label="New circuit" title="New circuit" disabled={actions.busy} onClick={actions.newCircuit}>
          <WorkspaceIcon name="add" /><span className="max-sm:sr-only">New</span>
        </Button>
        <nav className="flex shrink-0 items-center gap-0.5 max-sm:gap-0" aria-label="Editor">
          <Button variant="ghost" className={iconButton} disabled={!canUndo || actions.busy} aria-label="Undo" aria-keyshortcuts="Control+Z Meta+Z" title={`Undo (${MOD_KEY}+Z)`} onClick={() => void model.undo()}><WorkspaceIcon name="undo" /></Button>
          <Button variant="ghost" className={iconButton} disabled={!canRedo || actions.busy} aria-label="Redo" aria-keyshortcuts="Shift+Control+Z Shift+Meta+Z" title={`Redo (Shift+${MOD_KEY}+Z)`} onClick={() => void model.redo()}><WorkspaceIcon name="redo" /></Button>
        </nav>
        {dirty && <Button className={`${button} shrink-0 max-sm:w-11 max-sm:px-0`} aria-label="Save circuit" aria-keyshortcuts="Control+S Meta+S" title={`Save circuit (${MOD_KEY}+S)`} disabled={actions.busy} onClick={actions.save}>
          <WorkspaceIcon name="save" /><span className="max-sm:sr-only">Save</span>
        </Button>}
        <div className="hidden min-w-0 flex-1 max-sm:block lg:block" />
        {simulation && <SimulationControls className="shrink-0 border-r pr-2" />}
        <Button variant="ghost" className={`${button} shrink-0 max-xl:w-8 max-sm:w-11 aria-pressed:bg-action-tint aria-pressed:text-action`} id="signals-toggle" aria-label="Signals" aria-pressed={signalsOpen} aria-controls="signals" title="Signals" onClick={onToggleSignals}><WorkspaceIcon name="signals" /><span className="max-xl:sr-only">Signals</span></Button>
      </header>
    )}</WorkspaceDialog>
  );
}

function CircuitMenu({ title, children }: { title: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return <div ref={root} className="relative min-w-0 flex-1 max-sm:flex-[1_1_calc(100%-32px)] lg:max-w-64" onBlur={(event) => {
    // Some browsers blur buttons before an inside pointer click without focusing its target.
    // Outside pointer presses already dismiss the menu; only a known focus destination proves departure.
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }} onKeyDown={(event) => {
    if (event.key === "Escape" && open) { event.stopPropagation(); close(); }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => {
        const items = Array.from(root.current?.querySelectorAll<HTMLElement>("#circuit-menu button:not(:disabled), #circuit-menu a") ?? []);
        const index = items.indexOf(document.activeElement as HTMLElement);
        const down = event.key === "ArrowDown";
        const next = index < 0 ? (down ? 0 : items.length - 1)
          : (index + (down ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      });
    }
  }}>
    <Button ref={trigger} variant="ghost" aria-label="Circuit menu" aria-expanded={open} aria-controls="circuit-menu"
      className="h-11 w-full min-w-0 justify-start gap-1 px-2 text-left max-sm:px-1" onClick={(event) => { event.currentTarget.focus(); setOpen(!open); }}>
      <div className="min-w-0 flex-1">{title}</div><WorkspaceIcon name="chevron" size={14} />
    </Button>
    {open && <div id="circuit-menu" aria-label="Circuit actions" className="absolute top-full left-0 z-50 grid max-h-[calc(100dvh-64px)] w-64 max-w-[calc(100vw-40px)] overflow-auto rounded-lg border bg-popover p-1 shadow-float"
      onClick={(event) => {
        // Return focus before the action opens a dialog so native modal focus restoration finds the title.
        if ((event.target as Element).closest("button,a")) close();
      }} onClickCapture={(event) => {
        if ((event.target as Element).closest("button,a")) trigger.current?.focus();
      }}>{children}</div>}
  </div>;
}
