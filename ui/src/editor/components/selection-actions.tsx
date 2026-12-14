import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { findComponent, pinKey, wireKey } from "../model/circuit-edits";
import { bodyCenterX, HANDLE_TOP, pinLocation, wireMidpoint } from "../model/layout";
import { BUS_WIDTHS } from "../model/subcircuit-pins";
import { useEditor, useEditorView } from "./editor-context";
import { useOverlayPosition, type OverlayPlacement } from "./use-overlay-position";

const actionButton = "h-[26px] rounded-[5px] px-2.5 text-xs font-medium text-background hover:bg-[rgb(128_128_128/.3)] "
  + "hover:text-background focus-visible:ring-0 focus-visible:outline-2 focus-visible:-outline-offset-2 "
  + "focus-visible:outline-background";

const fieldClass = "h-[24px] rounded-sm border border-current bg-primary px-1 text-background focus-visible:outline-background";

function BusValueField({ label, value, onCommit }: { label: string; value: string; onCommit: (value: string) => Promise<void> }) {
  const [edit, setEdit] = useState<string>();
  return (
    <form className="flex items-center px-1" onSubmit={(event) => {
      event.preventDefault();
      const next = edit ?? value;
      setEdit(undefined);
      void onCommit(next);
    }}>
      <label className="flex items-center gap-1 text-xs font-medium text-background">
        {label}
        <input type="text" spellCheck={false} autoComplete="off" value={edit ?? value}
          className={`${fieldClass} w-20 font-mono`} onChange={(event) => setEdit(event.currentTarget.value.toUpperCase())}
          onBlur={() => setEdit(undefined)} />
      </label>
    </form>
  );
}

/** The actions for the selected component or wire, shown beside it while nothing else is under way. */
export function SelectionActions() {
  const { model, workspace: { companion, openSelectedSubcircuit } } = useEditorView();
  // Reading the draft only while idle keeps this panel still during drags and wiring.
  const draft = useEditor((state) => (state.interaction.kind === "idle" && state.selection ? state.draft : undefined));
  const definitions = useEditor((state) => state.definitions);
  const selection = useEditor((state) => state.selection);
  const toolbar = useRef<HTMLDivElement>(null);

  const part = draft && selection?.kind === "component" ? findComponent(draft, selection.id) : undefined;
  const busPart = part && "width" in part ? part : undefined;
  const busInput = busPart?.type === "INPUT" ? busPart : undefined;
  const busValue = useEditor((state) => state.selection?.kind === "component"
    ? state.levels.buses?.components[state.selection.id] : undefined);
  const connected = busPart && draft?.netlist.wires.some(({ from, to }) => from.component === busPart.id || to.component === busPart.id);
  const initialPart = !busInput && (part?.type === "INPUT" || part?.type === "DFF") ? part : undefined;
  const wire = draft && selection?.kind === "wire" ? selection.wire : undefined;
  let place: OverlayPlacement | undefined;
  if (part) {
    const { x, y } = draft!.positions.get(part.id)!;
    place = ({ width, height }, project) => {
      const anchor = project({ x: x + bodyCenterX(part.type), y: y + HANDLE_TOP });
      const above = anchor.y - 6 - height;
      return { x: anchor.x - width / 2, y: above >= 4 ? above : project({ x, y: y + 51 }).y };
    };
  } else if (wire) {
    const middle = wireMidpoint(
      pinLocation(draft!, definitions, wire.from, "output"), pinLocation(draft!, definitions, wire.to, "input"),
    );
    place = ({ width, height }, project) => {
      const { x, y } = project(middle);
      return { x: x - width / 2, y: y - 12 - height };
    };
  }
  useOverlayPosition(toolbar, place);

  return (
    <div
      ref={toolbar} id="selection-actions" role="toolbar" aria-label="Selection actions" hidden={!place}
      className="absolute z-10 flex w-max max-w-[calc(100cqw-8px)] max-h-[calc(100cqh-8px)] flex-wrap overflow-auto gap-0.5 rounded-[7px] bg-primary p-[3px] shadow-float"
    >
      {companion && part?.type === "SUBCIRCUIT" && (
        <Button variant="ghost" className={actionButton} data-action="open-saved-circuit"
          aria-keyshortcuts="O" title="Open saved circuit (O)" onClick={openSelectedSubcircuit}>
          Open saved circuit
        </Button>
      )}
      <Button
        variant="ghost" className={actionButton} data-action="toggle" aria-keyshortcuts="T" title="Toggle (T)"
        hidden={part?.type !== "INPUT" || Boolean(busInput)} onClick={() => part && void model.toggleInput(part.id)}
      >
        Toggle
      </Button>
      {busInput && (
        <>
          <BusValueField key={`${busInput.id}-live`} label="Value" value={busValue ?? "X".repeat(busInput.width)}
            onCommit={(value) => model.setInputValue(busInput.id, value)} />
          <BusValueField key={`${busInput.id}-initial`} label="Initial value" value={busInput.initial ?? "X".repeat(busInput.width)}
            onCommit={(value) => model.setInitial(busInput.id, value)} />
        </>
      )}
      {busPart && (
        <label className="flex items-center gap-1 px-2 text-xs font-medium text-background">
          Width
          <select className={fieldClass} value={busPart.width} disabled={connected}
            title={connected ? "Disconnect wires to change width" : undefined}
            onChange={(event) => void model.setWidth(busPart.id, Number(event.currentTarget.value))}>
            {BUS_WIDTHS.map((width) => <option key={width} value={width}>{width}</option>)}
          </select>
        </label>
      )}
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
