import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { pristineBlankDraft } from "../workspace/use-workspace-navigation";
import { openPickerHere, useEditor, useEditorView } from "./editor-context";

export function EmptyBoard() {
  const view = useEditorView();
  const canTryExample = view.workspace.canOpenHalfAdder(useEditor(pristineBlankDraft));
  const empty = useEditor((state) => state.draft.netlist.components.length === 0 && state.interaction.kind !== "picking");
  return (
    <div
      id="empty-board" hidden={!empty}
      className="pointer-events-none absolute inset-0 grid place-content-center gap-3 p-4 text-center text-muted-foreground"
    >
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" className="pointer-events-auto" onClick={() => openPickerHere(view)}>Add component</Button>
        {canTryExample && <Button id="try-half-adder" type="button" variant="outline" className="pointer-events-auto"
          onClick={view.workspace.openHalfAdder}>Try a half adder</Button>}
      </div>
      <p className="m-0">Double-click the canvas or press <Kbd>A</Kbd> to add a component.</p>
    </div>
  );
}
