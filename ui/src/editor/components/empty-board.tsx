import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { pristineBlankDraft } from "../workspace/use-workspace-navigation";
import { sheetOpenerOf, type SheetOpener } from "./component-library";
import { useEditor, useEditorView } from "./editor-context";

/** Starting points for a blank draft. Add does what the canvas tools' Add does at this width. */
export function EmptyBoard({ onAdd }: { onAdd(opener: SheetOpener): void }) {
  const view = useEditorView();
  const canTryExample = view.workspace.canOpenHalfAdder(useEditor(pristineBlankDraft));
  const empty = useEditor((state) => state.draft.netlist.components.length === 0 && state.interaction.kind === "idle");
  return (
    <div
      id="empty-board" hidden={!empty}
      className="pointer-events-none absolute inset-0 grid place-content-center gap-3 p-4 text-center text-muted-foreground"
    >
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" className="pointer-events-auto"
          onClick={(event) => onAdd(sheetOpenerOf(event))}>Add component</Button>
        {canTryExample && <Button id="try-half-adder" type="button" variant="outline" className="pointer-events-auto"
          onClick={view.workspace.openHalfAdder}>Try a half adder</Button>}
      </div>
      {/* A touch screen has no A key, and Add is right above. */}
      <p className="m-0 pointer-coarse:hidden">Double-click the canvas or press <Kbd>A</Kbd> to add a component.</p>
    </div>
  );
}
