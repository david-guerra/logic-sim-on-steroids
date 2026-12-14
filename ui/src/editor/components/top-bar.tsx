import { Button } from "@/components/ui/button";
import { useEditor, useEditorView } from "./editor-context";
import { MOD_KEY } from "./keys";
import { WorkspaceDialog } from "./workspace-dialog";
import { WorkspaceIcon } from "./workspace-icon";

const barButton = "h-8 gap-1.5 px-2 text-xs has-[>svg]:px-2 max-sm:h-11 max-sm:has-[>svg]:w-11 aria-expanded:bg-accent";

export function TopBar({ shortcutsOpen, onToggleShortcuts }: { shortcutsOpen: boolean; onToggleShortcuts(): void }) {
  const { model, workspace: { active, companion, saved } } = useEditorView();
  const canUndo = useEditor((state) => state.canUndo);
  const canRedo = useEditor((state) => state.canRedo);
  const components = useEditor((state) => state.draft.netlist.components);
  const name = saved?.name ?? active.conflict?.name ?? (active.exampleNetlist ? "Half adder" : "Untitled circuit");
  return (
    <header className="flex h-[54px] items-center gap-3 border-b bg-chrome px-4 max-sm:gap-0 max-sm:px-1">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[var(--highlight)] text-background max-sm:hidden">
        <WorkspaceIcon name="pulse" />
      </span>
      <h1 className="truncate border-r pr-4 text-sm font-semibold tracking-tight max-sm:px-2 max-sm:text-xs max-[360px]:sr-only" title={name}>{name}</h1>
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
        {companion && components.some(({ type }) => type === "SUBCIRCUIT") && (
          <Button variant="ghost" className={barButton} id="refresh-subcircuits"
            title="Load the latest saved subcircuit definitions"
            onClick={() => void model.refreshSubcircuits(companion.resolveSubcircuits, saved?.id)}>
            <WorkspaceIcon name="refresh" /><span className="max-md:sr-only">Refresh subcircuits</span>
          </Button>
        )}
        <Button variant="ghost" className={barButton} id="shortcuts-toggle" aria-expanded={shortcutsOpen}
          title="Keyboard shortcuts (?)" aria-controls="shortcuts" aria-keyshortcuts="?" onClick={onToggleShortcuts}>
          <WorkspaceIcon name="help" /><span className="max-md:sr-only">Shortcuts</span>
        </Button>
        <a href="./index.html" className="rounded-md px-2 py-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground">
          Setup
        </a>
        <WorkspaceDialog buttonClassName="h-8 px-3 text-xs shadow-none max-sm:h-11 max-sm:px-2" />
      </nav>
    </header>
  );
}
