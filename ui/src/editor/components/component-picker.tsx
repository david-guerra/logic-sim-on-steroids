import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import type { CircuitDefinition, SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import type { BusComponent, Kind } from "../../../../engine/types";
import type { Point } from "../model/layout";
import { BUS_WIDTHS, DEFAULT_BUS_WIDTH } from "../model/subcircuit-pins";
import type { CompanionClient } from "../workspace/companion-client";
import { useEditor, useEditorView } from "./editor-context";
import { useOverlayPosition } from "./use-overlay-position";

const choices: { kind: Kind; label: string; key: string; icon: ReactNode }[] = [
  {
    kind: "INPUT", label: "Input", key: "I",
    icon: <><rect x="1.5" y="2" width="12" height="10" rx="2" /><path d="M13.5 7H19" /></>,
  },
  {
    kind: "XOR", label: "XOR", key: "X",
    icon: <><path d="M4 1.5Q11 1 16 7Q11 13 4 12.5Q8 7 4 1.5Z" /><path d="M1.5 1.5Q5.5 7 1.5 12.5" /></>,
  },
  { kind: "AND", label: "AND", key: "A", icon: <path d="M3 1.5H10A5.5 5.5 0 0 1 10 12.5H3Z" /> },
  {
    kind: "OUTPUT", label: "Output", key: "O",
    icon: <><path d="M1 7H6.5" /><rect x="6.5" y="2" width="12" height="10" rx="2" /></>,
  },
  { kind: "CLOCK", label: "Clock", key: "C", icon: <path d="M1 10H5V4H10V10H15V4H19" /> },
  {
    kind: "DFF", label: "D flip-flop", key: "D",
    icon: <><rect x="4" y="1.5" width="12" height="11" rx="1" /><path d="M1 4.5H4M1 9.5H4L7 9.5L4 7.5M16 7H19" /></>,
  },
  { kind: "NOT", label: "NOT", key: "N", icon: <><path d="M3 1.5L14 7L3 12.5Z" /><circle cx="16" cy="7" r="2" /></> },
  { kind: "OR", label: "OR", key: "R", icon: <path d="M3 1.5Q12 1 17 7Q12 13 3 12.5Q7 7 3 1.5Z" /> },
  {
    kind: "NAND", label: "NAND", key: "B",
    icon: <><path d="M2 1.5H9A5.5 5.5 0 0 1 9 12.5H2Z" /><circle cx="16.5" cy="7" r="2" /></>,
  },
  {
    kind: "NOR", label: "NOR", key: "V",
    icon: <><path d="M2 1.5Q10 1 15 7Q10 13 2 12.5Q6 7 2 1.5Z" /><circle cx="17" cy="7" r="2" /></>,
  },
];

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
