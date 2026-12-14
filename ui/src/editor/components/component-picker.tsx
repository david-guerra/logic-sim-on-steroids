import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import type { CircuitDefinition, SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import type { BusComponent } from "../../../../engine/types";
import type { Point } from "../model/layout";
import { BUS_WIDTHS, DEFAULT_BUS_WIDTH } from "../model/subcircuit-pins";
import type { CompanionClient } from "../workspace/companion-client";
import { choices } from "./component-choices";
import { useEditor, useEditorView } from "./editor-context";
import { useOverlayPosition } from "./use-overlay-position";

const itemClass = "w-full justify-start gap-2.5 rounded-[5px] pr-1.5 pl-2 text-[13px] font-medium "
  + "focus-visible:bg-accent focus-visible:shadow-[inset_2px_0_0_var(--ink-strong)] focus-visible:ring-0 "
  + "focus-visible:outline-none";

const busChoices = [
  { type: "INPUT", label: "Multi-bit input" }, { type: "OUTPUT", label: "Multi-bit output" },
  { type: "SPLIT", label: "Split bus" }, { type: "JOIN", label: "Join bus" },
] as const satisfies readonly { type: BusComponent["type"]; label: string }[];

const byLetter = new Map(choices.map((choice) => [choice.key.toLowerCase(), choice.kind]));

/** The menu of components, opened at the pointer. A choice lands where the menu opened. */
export function ComponentPicker() {
  const { model, workspace: { companion, saved, camera } } = useEditorView();
  const draftRootId = useEditor((state) => state.rootId);
  const rootId = saved?.id ?? draftRootId;
  const at = useEditor((state) => (state.interaction.kind === "picking" ? state.interaction.at : undefined));
  const menu = useRef<HTMLDivElement>(null);
  const [widthChoice, setWidthChoice] = useState<{ at: Point; width: number }>();
  const busWidth = widthChoice && widthChoice.at === at ? widthChoice.width : DEFAULT_BUS_WIDTH;

  const placing = useRef<Point | undefined>(undefined);
  const [list, setList] = useState<{
    at: Point;
    companion: CompanionClient;
    rootId?: string;
    circuits?: SavedCircuitSummary[];
    error?: string;
  }>();
  const currentList = list?.at === at && list?.companion === companion && list?.rootId === rootId ? list : undefined;

  useEffect(() => {
    if (!at || !companion) return;
    let active = true;
    const context = { at, companion, rootId };
    void companion.listSubcircuits(rootId).then(
      (circuits) => { if (active) setList({ ...context, circuits }); },
      (error: Error) => { if (active) setList({ ...context, error: error.message }); },
    );
    return () => { active = false; };
  }, [at, companion, rootId]);

  async function placeSaved(id: string) {
    const picker = model.getState().interaction;
    if (!companion || !at || picker.kind !== "picking" || picker.at !== at || placing.current === at) return;
    placing.current = at;
    try {
      let definitions: Record<string, CircuitDefinition> = {};
      if (!Object.hasOwn(model.getState().definitions, id)) {
        const { name, circuit: { netlist, revision }, definitions: dependencies } = await companion.openResolved(id);
        definitions = { ...dependencies, [id]: { name, netlist, revision } };
      }
      if (model.getState().interaction === picker) await model.placeSubcircuit(id, definitions, rootId);
    } catch (error) {
      if (model.getState().interaction === picker) {
        setList({ ...currentList, at, companion, rootId, error: error instanceof Error ? error.message : String(error) });
      }
    } finally {
      if (placing.current === at) placing.current = undefined;
    }
  }

  useLayoutEffect(() => { if (at) camera.reveal(at); }, [at, camera]);
  useOverlayPosition(menu, at && (({ height }, project) => {
    const { x, y } = project(at);
    return { x: x + 12, y: y - height / 2 };
  }));
  useLayoutEffect(() => {
    if (at) menu.current?.querySelector<HTMLButtonElement>("[data-place]")?.focus();
  }, [at]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target instanceof HTMLSelectElement && event.key !== "Tab") return;
    const items = [...menu.current!.querySelectorAll<HTMLElement>("[data-place], #picker-bus-width")];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const letter = event.key.toLowerCase();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    } else if (event.key === "Home" || event.key === "End") {
      items[event.key === "Home" ? 0 : items.length - 1].focus();
    } else if (event.key === "Enter" || event.key === " ") {
      items[Math.max(index, 0)].click();
    } else if (event.key === "Tab") {
      const next = index + (event.shiftKey ? -1 : 1);
      if (next >= 0 && next < items.length) items[next].focus();
      else model.closePicker(true);
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey && byLetter.has(letter)) {
      void model.place(byLetter.get(letter)!);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div
      ref={menu} id="component-picker" role="menu" aria-label="Add component" hidden={!at} onKeyDown={onKeyDown}
      className="absolute z-10 grid max-h-[min(360px,calc(100cqh-8px))] w-[172px] overflow-y-auto rounded-lg border border-border-strong bg-popover p-1 shadow-float"
    >
      {choices.map(({ kind, label, key, icon }) => (
        <Button
          key={kind} variant="ghost" role="menuitem" data-place={kind} aria-keyshortcuts={key}
          onClick={() => void model.place(kind)}
          className={itemClass + " h-[30px] py-0"}
        >
          <svg viewBox="0 0 20 14" aria-hidden="true" className="h-3.5 w-5 fill-none stroke-foreground stroke-[1.3]">
            {icon}
          </svg>
          {label}
          <Kbd className="ms-auto">{key}</Kbd>
        </Button>
      ))}
      <div role="group" aria-label="Buses" className="mt-1 grid border-t pt-1">
        <label className="flex items-center justify-between px-2 py-1 text-xs text-muted-foreground">
          Bus width
          <select id="picker-bus-width" className="rounded border bg-popover text-foreground" value={busWidth}
            onChange={(event) => at && setWidthChoice({ at, width: Number(event.currentTarget.value) })}>
            {BUS_WIDTHS.map((width) => <option key={width} value={width}>{width} bits</option>)}
          </select>
        </label>
        {busChoices.map(({ type, label }) => (
          <Button key={type} variant="ghost" role="menuitem" data-place={type === "INPUT" || type === "OUTPUT" ? `BUS_${type}` : type}
            onClick={() => void model.placeBus(type, busWidth)} className={itemClass + " h-[30px] py-0"}>
            {label}
          </Button>
        ))}
        <Button variant="ghost" role="menuitem" data-place="LOW" onClick={() => void model.place("LOW")}
          className={itemClass + " h-[30px] py-0"}>Fixed zero</Button>
      </div>
      {currentList?.circuits && currentList.circuits.length > 0 && (
        <div role="group" aria-labelledby="picker-saved-circuits" className="mt-1 grid border-t pt-1">
          <p id="picker-saved-circuits" className="px-2 py-1 text-xs text-muted-foreground">Saved circuits</p>
          {currentList.circuits.map(({ id, name }) => (
            <Button key={id} variant="ghost" role="menuitem" data-place={id} className={itemClass + " h-auto min-h-[30px] whitespace-normal break-all py-1 text-left"}
              onClick={() => void placeSaved(id)}>
              {name}
            </Button>
          ))}
        </div>
      )}
      {currentList?.error && <p role="status" className="px-2 py-1 text-xs">{currentList.error}</p>}
    </div>
  );
}
