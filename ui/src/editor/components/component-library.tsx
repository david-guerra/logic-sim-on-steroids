import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { placementCenter } from "../model/layout";
import { BUS_WIDTHS, DEFAULT_BUS_WIDTH } from "../model/subcircuit-pins";
import { busChoices, choices, groups, type ComponentChoice } from "./component-choices";
import { WorkspaceIcon } from "./workspace-icon";
import { useSavedChoices } from "./use-saved-choices";
import { useEditorView } from "./editor-context";
import { useWideLayout } from "./use-wide-layout";

/** How the library sheet was opened. From the keyboard, the search field takes focus. */
export type SheetOpener = "keyboard" | "pointer";

/** How a click on an Add button opens the sheet. A click from the keyboard counts no presses. */
export const sheetOpenerOf = (event: { detail: number }): SheetOpener => event.detail === 0 ? "keyboard" : "pointer";

type LibraryChoice = ComponentChoice | typeof busChoices[number] | {
  kind: string; label: string; saved: true;
};

function choiceId(choice: LibraryChoice) {
  return `choice-${choice.kind}`;
}

/**
 * The searchable component library. On a wide screen it sits beside the canvas, and the author can collapse it. On a
 * narrower one, Add opens it as a sheet over the canvas, which closes before the chosen part is placed. A press
 * outside the sheet only closes it. Opening and closing the sheet leaves the wide layout's collapse choice as it was.
 */
export function ComponentLibrary({ sheetOpener, onCloseSheet }: {
  sheetOpener?: SheetOpener;
  onCloseSheet(returnFocus: boolean): void;
}) {
  const { model, workspace: { camera } } = useEditorView();
  const wide = useWideLayout();
  const aside = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const asSheet = !wide && sheetOpener !== undefined;
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState(DEFAULT_BUS_WIDTH);
  const saved = useSavedChoices((wide ? !collapsed : asSheet) ? "library" : undefined);
  const term = query.trim().toLowerCase();
  const matches = (choice: LibraryChoice) =>
    choice.label.toLowerCase().includes(term) || choice.kind.toLowerCase().includes(term);
  const buses = busChoices.filter(matches);
  const sections: { group: string; items: LibraryChoice[] }[] = [
    ...groups.map(group => ({ group, items: choices.filter(choice => choice.group === group && matches(choice)) })),
    { group: "Buses", items: buses },
    { group: "Saved circuits", items: saved.circuits.filter(({ name }) => name.toLowerCase().includes(term))
      .map(({ id, name }) => ({ kind: id, label: name, saved: true })) },
  ];
  const results = sections.flatMap(section => section.items);
  const active = results[index] ?? results[0];
  const status = saved.offline ? "Connect in Circuits to use saved circuits."
    : saved.loading ? "Loading saved circuits…"
    : saved.opening ? "Opening saved circuit…"
    : saved.error ?? (!saved.circuits.length ? "No eligible saved circuits" : undefined);

  useLayoutEffect(() => {
    if (!collapsed && toggle.current === document.activeElement) search.current?.focus();
  }, [collapsed]);

  useLayoutEffect(() => {
    if (!asSheet) return;
    if (sheetOpener === "keyboard") search.current?.focus();
    else aside.current?.focus({ preventScroll: true });
  }, [asSheet, sheetOpener]);

  useEffect(() => {
    if (wide && sheetOpener) onCloseSheet(false);
  }, [wide, sheetOpener, onCloseSheet]);

  // Esc closes the sheet from anywhere and returns focus to the Add that opened it.
  useEffect(() => {
    if (!asSheet) return;
    function escape(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      event.stopPropagation();
      filter("");
      onCloseSheet(true);
    }
    document.addEventListener("keydown", escape, true);
    return () => document.removeEventListener("keydown", escape, true);
  }, [asSheet, onCloseSheet]);

  useLayoutEffect(() => {
    if (active && search.current === document.activeElement) {
      document.getElementById(choiceId(active))?.scrollIntoView({ block: "nearest" });
    }
  }, [active, query]);

  function filter(value: string) {
    setQuery(value);
    setIndex(0);
  }

  function choose(choice: LibraryChoice, mode: "preview" | "immediate") {
    if (asSheet) {
      // The Add that opened the sheet may disappear once placement starts, so the canvas takes focus for the preview.
      onCloseSheet(false);
      if (mode === "preview") model.focusCanvas();
    }
    camera.setHand(false);
    const viewCenter = camera.capture().center;
    const at = mode === "preview" ? placementCenter(viewCenter) : undefined;
    if (at) camera.reveal(at);
    if ("saved" in choice) {
      void saved.placeSaved(choice.kind, at ?? "immediate");
    } else {
      if (!at) model.openPickerNear({ viewCenter });
      if ("type" in choice && choice.type !== "LOW") void model.placeBus(choice.type, width, at);
      else void model.place(choice.kind, at);
    }
    filter("");
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      filter("");
      model.focusSelection();
    } else if (event.target !== search.current) {
      return;
    } else if (event.key === "Enter" && active) {
      choose(active, "immediate");
    } else if ((event.key === "ArrowDown" || event.key === "ArrowUp") && results.length) {
      const next = (index + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
      setIndex(next);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const toggleLabel = collapsed ? "Expand library" : "Collapse library";
  return (<>
    {/* Covers the page behind the sheet, so a press there closes the sheet without acting on what lies below. */}
    {asSheet && <div aria-hidden="true" className="absolute inset-0 z-20 bg-black/10"
      onClick={() => { filter(""); onCloseSheet(false); }} />}
    <aside ref={aside} id="component-library" aria-label="Component library" tabIndex={-1}
      className={cn("shrink-0 flex-col bg-chrome outline-none", wide ? "flex border-r" : asSheet
        ? "absolute inset-x-2 bottom-2 z-30 flex max-h-[70%] rounded-xl border shadow-float sm:top-16 sm:right-auto sm:bottom-3 sm:left-3 sm:max-h-none sm:w-72"
        : "hidden")}
      style={wide ? { width: collapsed ? 48 : 220 } : undefined}>
      <div className="flex items-center justify-between px-2 pt-2">
        {(asSheet || !collapsed) && <h2 className="px-2 font-semibold">Components</h2>}
        {asSheet ? (
          <Button size="icon-sm" variant="ghost" className="size-11" title="Close library" aria-label="Close library"
            onClick={() => { filter(""); onCloseSheet(true); }}>
            <WorkspaceIcon name="close" />
          </Button>
        ) : (
          <Button ref={toggle} size="icon-sm" variant="ghost" title={toggleLabel} aria-label={toggleLabel}
            aria-expanded={!collapsed} aria-controls="library-content" onClick={() => {
              filter("");
              setCollapsed(!collapsed);
            }}>
            <WorkspaceIcon name="library" />
          </Button>
        )}
      </div>
      <div id="library-content" hidden={wide && collapsed} className="flex min-h-0 flex-col">
        <div className="relative m-3" onKeyDown={navigate}>
          <Input ref={search} role="combobox" aria-label="Search components" placeholder="Search components"
            autoComplete="off" spellCheck={false} aria-expanded="true" aria-controls="component-results"
            aria-activedescendant={active && choiceId(active)} aria-autocomplete="list"
            value={query} onChange={event => filter(event.target.value)}
            className="h-8 bg-background pr-8 max-lg:h-11 max-lg:pr-11 md:text-[13px]" />
          {query && <Button variant="ghost" size="icon-xs" aria-label="Clear search"
            className="absolute top-1 right-1 max-lg:top-0 max-lg:right-0 max-lg:size-11"
            onClick={() => { filter(""); search.current?.focus(); }}>×</Button>}
        </div>
        {buses.some(choice => choice.type !== "LOW") && (
          <label className="mb-2 flex items-center justify-between px-4 text-xs text-muted-foreground">
            Bus width
            <select className="rounded border bg-background px-1 py-1 text-foreground max-lg:py-2.5" value={width}
              onChange={event => setWidth(Number(event.currentTarget.value))}>
              {BUS_WIDTHS.map(bits => <option key={bits} value={bits}>{bits} bits</option>)}
            </select>
          </label>
        )}
        {!active && !saved.loading && <p role="status" className="px-4 text-muted-foreground">No components found</p>}
        <div role="listbox" id="component-results" aria-label="Components" className="overflow-y-auto px-2 pb-3">
          {sections.map(({ group, items }) => items.length > 0 && (
            <div key={group} role="group" aria-label={group} className="mb-3">
              <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">{group}</h3>
              {items.map(choice => (
                <button key={choice.kind} type="button" role="option" tabIndex={-1} id={choiceId(choice)}
                  aria-selected={choice === active} onClick={event => choose(choice, event.detail > 0 ? "preview" : "immediate")}
                  className="flex min-h-8 w-full items-center gap-3 max-lg:min-h-11 rounded-md px-2 py-1 text-left [overflow-wrap:anywhere] hover:bg-accent
                    [aside:focus-within_&]:aria-selected:bg-background [aside:focus-within_&]:aria-selected:shadow-[inset_2px_0_var(--ink-strong)]">
                  <svg viewBox="0 0 20 14" aria-hidden="true" className="h-4 w-6 shrink-0 fill-none stroke-current stroke-[1.3]">
                    {"saved" in choice
                      ? <path d="M4 1H16V13H4ZM0 4H4M0 10H4M16 4H20M16 10H20" />
                      : choice.icon}
                  </svg>
                  {choice.label}
                </button>
              ))}
            </div>
          ))}
        </div>
        <div className="flex max-h-32 shrink-0 items-center gap-2 overflow-y-auto border-t px-3 py-2 text-xs text-muted-foreground">
          <p role="status" className="flex-1 [overflow-wrap:anywhere]">{status ?? "Saved circuits"}</p>
          {!saved.offline && <Button variant="ghost" size="sm" className="max-lg:h-11" disabled={Boolean(saved.loading)}
            aria-label="Reload saved circuits" onClick={saved.reload}>Reload</Button>}
        </div>
      </div>
    </aside>
  </>);
}
