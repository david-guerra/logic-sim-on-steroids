import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { findComponent, pinKey, wireKey } from "../model/circuit-edits";
import { bodyCenterX, HANDLE_TOP, pinLocation, wireMidpoint } from "../model/layout";
import { useEditor, useEditorView } from "./editor-context";
import { useOverlayPosition, type OverlayPlacement } from "./use-overlay-position";

const actionButton = "h-[26px] rounded-[5px] px-2.5 text-xs font-medium text-background hover:bg-[rgb(128_128_128/.3)] "
  + "hover:text-background focus-visible:ring-0 focus-visible:outline-2 focus-visible:-outline-offset-2 "
  + "focus-visible:outline-background";

/** The actions for the selected component or wire, shown beside it while nothing else is under way. */
export function SelectionActions() {
  const { model } = useEditorView();
  // Reading the draft only while idle keeps this panel still during drags and wiring.
  const draft = useEditor((state) => (state.interaction.kind === "idle" && state.selection ? state.draft : undefined));
  const definitions = useEditor((state) => state.definitions);
  const selection = useEditor((state) => state.selection);
  const bounds = useEditor((state) => state.bounds);
  const toolbar = useRef<HTMLDivElement>(null);

  const part = draft && selection?.kind === "component" ? findComponent(draft, selection.id) : undefined;
  const initialPart = part?.type === "INPUT" || part?.type === "DFF" ? part : undefined;
  const wire = draft && selection?.kind === "wire" ? selection.wire : undefined;
  let place: OverlayPlacement | undefined;
  if (part) {
    const { x, y } = draft!.positions.get(part.id)!;
    place = ({ width, height }) => {
      const above = y + HANDLE_TOP - 6 - height;
      return { left: x + bodyCenterX(part.type) - width / 2, top: above >= 4 ? above : y + 51 };
    };
  } else if (wire) {
    const middle = wireMidpoint(
      pinLocation(draft!, definitions, wire.from, "output"), pinLocation(draft!, definitions, wire.to, "input"),
    );
    place = ({ width, height }) => ({ left: middle.x - width / 2, top: middle.y - 12 - height });
  }
  useOverlayPosition(toolbar, place, bounds);

  return (
    <div
      ref={toolbar} id="selection-actions" role="toolbar" aria-label="Selection actions" hidden={!place}
      className="absolute z-10 flex gap-0.5 rounded-[7px] bg-primary p-[3px] shadow-float"
    >
      <Button
        variant="ghost" className={actionButton} data-action="toggle" aria-keyshortcuts="T" title="Toggle (T)"
        hidden={part?.type !== "INPUT"} onClick={() => part && void model.toggleInput(part.id)}
      >
        Toggle
      </Button>
      {initialPart && (
        <label className="flex items-center gap-1 px-2 text-xs font-medium text-background">
          Initial signal
          <select
            className="h-[24px] rounded-sm border border-current bg-primary px-1 text-background
              focus-visible:outline-background"
            value={initialPart.initial ?? "X"}
            onChange={(event) => {
              const { value } = event.currentTarget;
              void model.setInitial(initialPart.id, value === "X" ? "X" : value === "1" ? 1 : 0);
            }}
          >
            <option value="0">0</option>
            <option value="1">1</option>
            <option value="X">X</option>
          </select>
        </label>
      )}
      <Button
        variant="ghost" className={actionButton} data-action="rename" aria-keyshortcuts="F2" title="Rename (F2)"
        hidden={!part} onClick={() => part && model.startRename(part.id)}
      >
        Rename
      </Button>
      <Button
        variant="ghost" className={actionButton} data-action="delete" aria-keyshortcuts="Delete" title="Delete (Delete)"
        aria-label={part ? `Delete ${part.id}` : wire ? `Delete wire ${pinKey(wire.from)} → ${wireKey(wire)}` : "Delete"}
        onClick={() => void model.removeSelection()}
      >
        Delete
      </Button>
    </div>
  );
}
