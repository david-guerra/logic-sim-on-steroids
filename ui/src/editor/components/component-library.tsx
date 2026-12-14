import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { placementCenter } from "../model/layout";
import { choices, groups, type ComponentChoice } from "./component-choices";
import { WorkspaceIcon } from "./workspace-icon";
import { useEditorView } from "./editor-context";

function choiceId(choice: ComponentChoice) {
  return `choice-${choice.kind}`;
}

export function ComponentLibrary() {
  const { model, workspace: { camera } } = useEditorView();
  const toggle = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const term = query.trim().toLowerCase();
  const sections = groups.map(group => ({
    group,
    items: choices.filter(choice => choice.group === group &&
      (choice.label.toLowerCase().includes(term) || choice.kind.toLowerCase().includes(term))),
  }));
  const results = sections.flatMap(section => section.items);
  const active = results[index];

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

  function choose(choice: ComponentChoice, mode: "preview" | "immediate") {
    camera.setHand(false);
    const viewCenter = camera.capture().center;
    if (mode === "preview") {
      const at = placementCenter(viewCenter);
      camera.reveal(at);
      model.preview(choice.kind, at);
    } else {
      model.openPickerNear({ viewCenter });
      void model.place(choice.kind);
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
        {!active && <p role="status" className="px-4 text-muted-foreground">No components found</p>}
        <div role="listbox" id="component-results" aria-label="Components" className="overflow-y-auto px-2 pb-3">
          {sections.map(({ group, items }) => items.length > 0 && (
            <div key={group} role="group" aria-label={group} className="mb-3">
              <h3 className="px-2 py-1 text-xs font-medium text-muted-foreground">{group}</h3>
              {items.map(choice => (
                <button key={choice.kind} type="button" role="option" tabIndex={-1} id={choiceId(choice)}
                  aria-selected={choice === active} onClick={event => choose(choice, event.detail > 0 ? "preview" : "immediate")}
                  className="flex h-8 w-full items-center gap-3 rounded-md px-2 hover:bg-accent
                    [aside:focus-within_&]:aria-selected:bg-background [aside:focus-within_&]:aria-selected:shadow-[inset_2px_0_var(--ink-strong)]">
                  <svg viewBox="0 0 20 14" aria-hidden="true" className="h-4 w-6 fill-none stroke-current stroke-[1.3]">
                    {choice.icon}
                  </svg>
                  {choice.label}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}
