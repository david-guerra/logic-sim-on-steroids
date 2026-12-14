import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { placementCenter } from "../model/layout";
import { BUS_WIDTHS, DEFAULT_BUS_WIDTH } from "../model/subcircuit-pins";
import { busChoices, choices, groups, type ComponentChoice } from "./component-choices";
import { WorkspaceIcon } from "./workspace-icon";
import { useSavedChoices } from "./use-saved-choices";
import { useEditorView } from "./editor-context";

type LibraryChoice = ComponentChoice | typeof busChoices[number] | {
  kind: string; label: string; saved: true;
};

function choiceId(choice: LibraryChoice) {
  return `choice-${choice.kind}`;
}

export function ComponentLibrary() {
  const { model, workspace: { camera } } = useEditorView();
  const toggle = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [width, setWidth] = useState(DEFAULT_BUS_WIDTH);
  const saved = useSavedChoices(collapsed ? undefined : "library");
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
    if (active && search.current === document.activeElement) {
      document.getElementById(choiceId(active))?.scrollIntoView({ block: "nearest" });
    }
  }, [active, query]);

  function filter(value: string) {
    setQuery(value);
    setIndex(0);
  }

  function choose(choice: LibraryChoice, mode: "preview" | "immediate") {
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
  return (
    <aside aria-label="Component library" className="hidden shrink-0 flex-col border-r bg-chrome lg:flex"
      style={{ width: collapsed ? 48 : 220 }}>
      <div className="flex items-center justify-between px-2 pt-2">
        {!collapsed && <h2 className="px-2 font-semibold">Components</h2>}
        <Button ref={toggle} size="icon-sm" variant="ghost" title={toggleLabel} aria-label={toggleLabel}
          aria-expanded={!collapsed} aria-controls="library-content" onClick={() => {
            filter("");
            setCollapsed(!collapsed);
          }}>
          <WorkspaceIcon name="library" />
        </Button>
      </div>
      <div id="library-content" hidden={collapsed} className="flex min-h-0 flex-col">
        <div className="relative m-3" onKeyDown={navigate}>
          <Input ref={search} role="combobox" aria-label="Search components" placeholder="Search components"
            autoComplete="off" spellCheck={false} aria-expanded="true" aria-controls="component-results"
            aria-activedescendant={active && choiceId(active)} aria-autocomplete="list"
            value={query} onChange={event => filter(event.target.value)}
            className="h-8 bg-background pr-8 md:text-[13px]" />
          {query && <Button variant="ghost" size="icon-xs" aria-label="Clear search" className="absolute top-1 right-1"
            onClick={() => { filter(""); search.current?.focus(); }}>×</Button>}
        </div>
        {buses.some(choice => choice.type !== "LOW") && (
          <label className="mb-2 flex items-center justify-between px-4 text-xs text-muted-foreground">
            Bus width
            <select className="rounded border bg-background px-1 py-1 text-foreground" value={width}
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
                  className="flex min-h-8 w-full items-center gap-3 rounded-md px-2 py-1 text-left [overflow-wrap:anywhere] hover:bg-accent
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
          {!saved.offline && <Button variant="ghost" size="sm" disabled={Boolean(saved.loading)}
            aria-label="Reload saved circuits" onClick={saved.reload}>Reload</Button>}
        </div>
      </div>
    </aside>
  );
}
