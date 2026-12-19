import { BusValueField } from "./bus-value-field";
import { Button } from "@/components/ui/button";
import { findComponent, pinKey, wireKey } from "../model/circuit-edits";
import { outputValue, widthOf } from "../model/editor-model";
import { definitionOf, pinsFor } from "../model/subcircuit-pins";
import { useEditor, useEditorView } from "./editor-context";
import { WorkspaceIcon } from "./workspace-icon";

export const barButton = "h-[31px] gap-1.5 rounded-[7px] px-2.5 text-xs font-medium touch-target";
const field = "touch-target h-7 rounded-md border border-input bg-background px-1 text-xs text-foreground";
const rule = <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-border max-sm:hidden" />;

/** The widths an INPUT or OUTPUT can take, and the wider widths a SPLIT or JOIN can take. */
export function widthChoices(type: string) {
  return Array.from({ length: 8 }, (_, index) => index + 1).filter((width) => width > 1 || type === "INPUT" || type === "OUTPUT");
}

export const bits = (width: number) => `${width} bit${width === 1 ? "" : "s"}`;

/**
 * Edits the selected component or wire from the context bar while nothing else is under way: its value, width and
 * initial signal, and the actions that rename, open, or remove it. A wired component shows its width with the reason
 * it cannot change.
 */
export function SelectionActions() {
  const { model, workspace: { companion, openSelectedSubcircuit } } = useEditorView();
  // Reading the draft only while idle keeps this panel still during drags and wiring.
  const draft = useEditor((state) => (state.interaction.kind === "idle" && state.selection ? state.draft : undefined));
  const definitions = useEditor((state) => state.definitions);
  const levels = useEditor((state) => state.levels);
  const selection = useEditor((state) => state.selection);
  const part = draft && selection?.kind === "component" ? findComponent(draft, selection.id) : undefined;
  const wire = draft && selection?.kind === "wire" ? selection.wire : undefined;
  if (!part && !wire) return null;

  const resizable = part && ["INPUT", "OUTPUT", "SPLIT", "JOIN"].includes(part.type) ? part : undefined;
  const busInput = part?.type === "INPUT" && "width" in part ? part : undefined;
  const busValue = busInput && levels.buses?.components[busInput.id];
  const connected = resizable && draft!.netlist.wires.some(({ from, to }) => from.component === resizable.id || to.component === resizable.id);
  const initialPart = !busInput && (part?.type === "INPUT" || part?.type === "DFF") ? part : undefined;
  let wireValue: string | undefined;
  if (wire) {
    const index = draft!.netlist.components.findIndex(({ id }) => id === wire.from.component);
    const source = draft!.netlist.components[index];
    const width = pinsFor(source, definitionOf(source, definitions))
      .find(({ id, direction }) => id === wire.from.pin && direction === "output")?.width;
    wireValue = String(outputValue(levels, source, index, wire.from, width));
  }

  return (
    <div id="selection-actions" role="toolbar" aria-label="Selection actions"
      className="flex max-w-full flex-wrap items-center justify-center gap-1.5">
      {part ? (
        <strong className="max-w-40 truncate px-1 font-mono text-xs" title={part.id}>{part.id}</strong>
      ) : (
        <strong className="flex items-center gap-1 px-1 font-mono text-xs">
          {pinKey(wire!.from)}<WorkspaceIcon name="next" size={12} />{wireKey(wire!)}
          <code className="ml-1 rounded bg-accent px-1.5">{wireValue}</code>
        </strong>
      )}
      {resizable && (connected ? (
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground" id="width-locked">
          <span className="flex items-center gap-1 rounded-md bg-accent px-2 py-1 font-medium text-foreground">
            {bits(widthOf(resizable))}<WorkspaceIcon name="link" size={13} />
          </span>
          Disconnect wires to change width
        </span>
      ) : (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Width
          <select id="selection-width" className={field} value={widthOf(resizable)}
            onChange={(event) => void model.setWidth(resizable.id, Number(event.currentTarget.value))}>
            {widthChoices(resizable.type).map((width) => <option key={width} value={width}>{bits(width)}</option>)}
          </select>
        </label>
      ))}
      {busInput && (
        <>
          <BusValueField key={`${busInput.id}-live`} label="Value" value={typeof busValue === "string" ? busValue : "X".repeat(busInput.width)}
            onCommit={(value) => model.setInputValue(busInput.id, value)} />
          <BusValueField key={`${busInput.id}-initial`} label="Initial value" value={busInput.initial ?? "X".repeat(busInput.width)}
            onCommit={(value) => model.setInitial(busInput.id, value)} />
        </>
      )}
      {initialPart && (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Initial signal
          <select className={field} value={initialPart.initial ?? "X"}
            onChange={(event) => {
              const { value } = event.currentTarget;
              void model.setInitial(initialPart.id, value === "X" ? "X" : value === "1" ? 1 : 0);
            }}>
            <option value="0">0</option>
            <option value="1">1</option>
            <option value="X">X</option>
          </select>
        </label>
      )}
      {rule}
      {companion && part?.type === "SUBCIRCUIT" && (
        <Button variant="ghost" className={barButton} data-action="open-saved-circuit"
          aria-keyshortcuts="O" title="Open saved circuit (O)" onClick={openSelectedSubcircuit}>
          Open saved circuit
        </Button>
      )}
      {part?.type === "INPUT" && !busInput && (
        <Button variant="ghost" className={barButton} data-action="toggle" aria-keyshortcuts="T" title="Toggle (T)"
          onClick={() => void model.toggleInput(part.id)}>
          Toggle
        </Button>
      )}
      {part && (
        <Button variant="ghost" className={barButton} data-action="rename" aria-keyshortcuts="F2" title="Rename (F2)"
          onClick={() => model.startRename(part.id)}>
          Rename
        </Button>
      )}
      <Button variant="ghost" className={barButton} data-action="delete" aria-keyshortcuts="Delete" title="Delete (Delete)"
        aria-label={part ? `Delete ${part.id}` : `Delete wire ${pinKey(wire!.from)} → ${wireKey(wire!)}`}
        onClick={() => void model.removeSelection()}>
        Delete
      </Button>
      <Button variant="ghost" size="icon-sm" className="touch-target size-[31px]" aria-label="Clear selection"
        title="Clear selection (Esc)" onClick={() => {
          model.select(undefined);
          model.focusCanvas();
        }}>
        <WorkspaceIcon name="close" size={16} />
      </Button>
    </div>
  );
}
