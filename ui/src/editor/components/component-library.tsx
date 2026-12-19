import {
  useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type AriaAttributes, type KeyboardEvent, type RefObject,
} from "react";
import type { SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { placementCenter } from "../model/layout";
import { DEFAULT_BUS_WIDTH } from "../model/subcircuit-pins";
import { inventory, partMatches, PartIcon, type Part, type PartKind } from "./component-choices";
import { useEditorView } from "./editor-context";
import { useSavedChoices } from "./use-saved-choices";
import { WorkspaceIcon } from "./workspace-icon";

/** How the library sheet was opened. From the keyboard, the search field takes focus. */
export type SheetOpener = "keyboard" | "pointer";

/** How a click on a button opens a panel. A click from the keyboard counts no presses. */
export const sheetOpenerOf = (event: { detail: number }): SheetOpener => event.detail === 0 ? "keyboard" : "pointer";

export type LibraryTab = "components" | "saved";

const choiceId = (kind: string) => `choice-${kind}`;

const searchField = "h-8 bg-background pr-8 pl-8 max-sm:h-11 md:text-[13px]";

function SearchField({ value, label, shortcut, onChange, onKeyDown, inputRef, ...aria }: {
  value: string;
  label: string;
  shortcut: string;
  onChange(value: string): void;
  onKeyDown?(event: KeyboardEvent<HTMLInputElement>): void;
  inputRef: RefObject<HTMLInputElement | null>;
} & AriaAttributes & { role?: string }) {
  return (
    <div className="relative mx-3 mb-2 text-muted-foreground">
      <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2"><WorkspaceIcon name="search" size={15} /></span>
      <Input ref={inputRef} type="search" aria-label={label} placeholder={label} autoComplete="off" spellCheck={false}
        value={value} onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown}
        className={cn(searchField, "peer [&::-webkit-search-cancel-button]:hidden")} {...aria} />
      {/* The hint names the key that reaches this field, until the field is in use. */}
      <Kbd aria-hidden="true" className="absolute top-1/2 right-2 -translate-y-1/2 peer-focus:hidden peer-[:not(:placeholder-shown)]:hidden max-sm:hidden">
        {shortcut}
      </Kbd>
    </div>
  );
}

/**
 * Every component in one inventory, grouped as the dock groups them, with search. A click starts placing the part,
 * which waits in the middle of the view and follows the pointer. Enter in the search places the highlighted part at
 * once beside the selection.
 */
function ComponentsTab({ hidden, search, onPlace, onClose }: {
  hidden: boolean;
  search: RefObject<HTMLInputElement | null>;
  onPlace(kind: PartKind, keyboard: boolean): void;
  onClose(): void;
}) {
  const { model, workspace: { camera } } = useEditorView();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const sections = inventory
    .map((group) => ({ ...group, parts: group.parts.filter((part) => partMatches(part, group.name, query)) }))
    .filter(({ parts }) => parts.length > 0);
  const results = sections.flatMap(({ parts }) => parts);
  const active: Part | undefined = results[index] ?? results[0];

  useLayoutEffect(() => {
    if (active && search.current === document.activeElement) {
      document.getElementById(choiceId(active.kind))?.scrollIntoView({ block: "nearest" });
    }
  }, [active, search]);

  function filter(value: string) {
    setQuery(value);
    setIndex(0);
  }

  /** Enter places at once beside the selection, so a keyboard can build without aiming. */
  function placeNow(part: Part) {
    camera.setHand(false);
    model.openPickerNear({ viewCenter: camera.capture().center });
    if (part.kind === "SPLIT" || part.kind === "JOIN") void model.placeBus(part.kind, DEFAULT_BUS_WIDTH);
    else void model.place(part.kind);
    filter("");
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      if (query) filter("");
      else onClose();
    } else if (event.key === "Enter" && active) {
      placeNow(active);
    } else if (event.key.startsWith("Arrow") && results.length && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      setIndex((index + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div id="library-components" role="tabpanel" aria-labelledby="library-tab-components" hidden={hidden}
      className="flex min-h-0 flex-1 flex-col">
      <SearchField inputRef={search} value={query} label="Find a component" shortcut="A" onChange={filter}
        onKeyDown={navigate} role="combobox" aria-expanded aria-controls="component-results"
        aria-activedescendant={active && choiceId(active.kind)} aria-autocomplete="list" />
      {!active && (
        <div role="status" className="px-4 py-2 text-xs text-muted-foreground">
          No matching components.{" "}
          <button type="button" id="clear-component-search" className="font-medium text-foreground underline underline-offset-2" onClick={() => {
            filter("");
            search.current?.focus();
          }}>Clear search</button>
        </div>
      )}
      <div role="listbox" id="component-results" aria-label="Components"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-2.5">
        {sections.map(({ id, name, parts }) => (
          <div key={id} role="group" aria-labelledby={`library-group-${id}`} className="border-t py-1.5 first:border-t-0 first:pt-0">
            <h3 id={`library-group-${id}`} className="px-1.5 py-1.5 text-xs font-semibold text-muted-foreground">{name}</h3>
            <div className="grid grid-cols-2 gap-x-[3px] gap-y-0.5">
              {parts.map((part) => (
                <button key={part.kind} type="button" role="option" tabIndex={-1} id={choiceId(part.kind)}
                  aria-selected={part === active} title={part.hint ?? part.label}
                  onClick={(event) => {
                    filter("");
                    onPlace(part.kind, event.detail === 0);
                  }}
                  className="flex h-9 min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left text-xs font-medium last:odd:col-span-2 hover:bg-accent max-sm:h-11
                    [aside:focus-within_&]:aria-selected:bg-accent [aside:focus-within_&]:aria-selected:shadow-[inset_2px_0_var(--ink-strong)]">
                  <span className="text-muted-foreground"><PartIcon part={part} size={20} /></span>
                  <span className="truncate">{part.label}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p className="border-t px-3.5 py-2.5 text-xs text-muted-foreground">
        <span className="pointer-coarse:hidden max-sm:hidden">Click a component, then click the canvas.</span>
        <span className="hidden pointer-coarse:inline max-sm:inline">Choose a part, then tap the canvas.</span>
      </p>
    </div>
  );
}

/**
 * Saved circuits in the paired workspace. Open edits one as its own draft, keeping this draft available. Place adds
 * it here as a linked subcircuit, which the companion allows only for circuits without a clock or flip-flop that do
 * not contain this circuit.
 */
function SavedTab({ hidden, search, onClose, onStarted }: {
  hidden: boolean;
  search: RefObject<HTMLInputElement | null>;
  onClose(): void;
  /** Placement or another circuit's draft has started, which closes a sheet over the canvas. */
  onStarted(): void;
}) {
  const { model, workspace } = useEditorView();
  const { companion, saved, active, inactiveDrafts, camera } = workspace;
  const dirty = useSyncExternalStore(model.subscribe, workspace.isActiveDirty);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<string>();
  const [all, setAll] = useState<{ circuits?: SavedCircuitSummary[]; error?: string }>({});
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const eligible = useSavedChoices(!hidden && companion ? "library" : undefined);

  useEffect(() => {
    if (hidden || !companion) return;
    let current = true;
    void companion.list().then(
      (circuits) => { if (current) setAll({ circuits }); },
      (error: Error) => { if (current) setAll({ error: error.message }); },
    );
    return () => { current = false; };
  }, [hidden, companion, revision]);

  if (!companion) {
    return (
      <div id="library-saved" role="tabpanel" aria-labelledby="library-tab-saved" hidden={hidden} className="grid gap-3 px-4 py-2">
        <p className="text-xs text-muted-foreground">Connect a circuit workspace to open and place saved circuits.</p>
        <Button variant="outline" size="sm" className="justify-self-start max-sm:h-11"
          onClick={() => document.getElementById("workspace-toggle")?.click()}>
          Connect…
        </Button>
      </div>
    );
  }

  const term = query.trim().toLowerCase();
  const circuits = (all.circuits ?? []).filter(({ name }) => name.toLowerCase().includes(term));
  const selected = circuits.find(({ id }) => id === chosen) ?? circuits[0];
  const current = selected && selected.id === saved?.id;
  const placeable = selected && eligible.circuits.some(({ id }) => id === selected.id);
  const blocked = !selected ? undefined : current ? "This is the circuit you are editing."
    : eligible.loading ? "Checking whether it can be placed…"
    : !placeable ? "Can’t place it here: it contains this circuit, or it has a clock or flip-flop. Open it to edit or step it."
    : undefined;
  const unsaved = (id: string) => (id === active.circuitId && dirty) || inactiveDrafts.has(id);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await action();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div id="library-saved" role="tabpanel" aria-labelledby="library-tab-saved" hidden={hidden} className="flex min-h-0 flex-1 flex-col">
      <SearchField inputRef={search} value={query} label="Find a circuit" shortcut="/" onChange={setQuery}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          if (query) setQuery("");
          else onClose();
        }} />
      <div role="list" aria-label="Saved circuits" className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-2">
        {circuits.map(({ id, name }) => (
          <div key={id} role="listitem">
            <button type="button" data-saved-circuit={id} aria-pressed={id === selected?.id} onClick={() => setChosen(id)}
              className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left text-xs font-medium hover:bg-accent aria-pressed:bg-accent max-sm:min-h-11">
              <span className="text-muted-foreground"><WorkspaceIcon name="chip" size={16} /></span>
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{name}</span>
              {unsaved(id) && <span className="text-[11px] font-normal text-muted-foreground">Unsaved</span>}
              {id === saved?.id && <span aria-label="Open now"><WorkspaceIcon name="check" size={14} /></span>}
            </button>
          </div>
        ))}
        <p role="status" className="px-2 py-2 text-xs text-muted-foreground empty:hidden">
          {all.error ?? (!all.circuits ? "Loading saved circuits…" : circuits.length === 0 ? (term ? "No matching circuits" : "No saved circuits yet") : "")}
        </p>
      </div>
      {selected && (
        <section aria-label="Saved circuit" className="grid gap-2 border-t px-3.5 py-3">
          <h3 className="text-[13px] font-semibold [overflow-wrap:anywhere]">{selected.name}</h3>
          <p className="text-xs text-muted-foreground">{blocked ?? "Place it as a linked subcircuit, or open it to edit."}</p>
          {(problem ?? eligible.error) && <p role="alert" className="report-error text-xs [overflow-wrap:anywhere]">{problem ?? eligible.error}</p>}
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="flex-1 max-sm:h-11" data-action="open-saved" disabled={busy || current}
              onClick={() => void act(async () => {
                await workspace.openFromCircuits(companion, { key: selected.id });
                onStarted();
              })}>
              Open
            </Button>
            <Button size="sm" className="flex-1 max-sm:h-11" data-action="place-saved" disabled={busy || Boolean(blocked)}
              onClick={(event) => void act(async () => {
                camera.setHand(false);
                const keyboard = event.detail === 0;
                const at = placementCenter(camera.capture().center);
                if (!keyboard) camera.reveal(at);
                onStarted();
                await eligible.placeSaved(selected.id, keyboard ? "immediate" : at);
              })}>
              <WorkspaceIcon name="add" size={15} />Place
            </Button>
          </div>
        </section>
      )}
      <div className="flex items-center justify-between border-t px-3.5 py-1.5 text-xs text-muted-foreground">
        <span>{eligible.opening ? "Opening saved circuit…" : ""}</span>
        <Button variant="ghost" size="sm" className="max-sm:h-11" onClick={() => {
          setRevision((value) => value + 1);
          eligible.reload();
        }}>Reload</Button>
      </div>
    </div>
  );
}

/**
 * The optional library sidebar, with Components and Saved circuits tabs. Beside a wide canvas it stays open while
 * the author works. On a phone it opens over the canvas and closes once placement starts; a press outside it only
 * closes it.
 */
export function ComponentLibrary({ open, overlay, tab, focusRequest, onTab, onClose, onPlace, onDismissSheet }: {
  open: boolean;
  overlay: boolean;
  tab: LibraryTab;
  /** Changes when a key asks for the current tab's search field. */
  focusRequest: number;
  onTab(tab: LibraryTab): void;
  onClose(returnFocus: boolean): void;
  onPlace(kind: PartKind, keyboard: boolean): void;
  /** Closes the sheet without placing anything, after a press outside it. */
  onDismissSheet(): void;
}) {
  const componentSearch = useRef<HTMLInputElement>(null);
  const savedSearch = useRef<HTMLInputElement>(null);
  const tabs = useRef<HTMLDivElement>(null);

  /** The last request for a search field this library answered, so switching tabs later leaves focus alone. */
  const answered = useRef(0);
  useLayoutEffect(() => {
    if (!open || focusRequest === answered.current) return;
    answered.current = focusRequest;
    const field = (tab === "components" ? componentSearch : savedSearch).current;
    field?.focus();
    field?.select();
  }, [open, tab, focusRequest]);

  function moveTab(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next: LibraryTab = event.key === "Home" ? "components" : event.key === "End" ? "saved"
      : tab === "components" ? "saved" : "components";
    onTab(next);
    tabs.current?.querySelector<HTMLButtonElement>(`#library-tab-${next}`)?.focus();
  }

  const tabButton = (id: LibraryTab, label: string) => (
    <button type="button" role="tab" id={`library-tab-${id}`} aria-selected={tab === id} tabIndex={tab === id ? 0 : -1}
      aria-controls={`library-${id}`} onClick={() => onTab(id)}
      className="relative h-9 px-1 text-[13px] font-medium whitespace-nowrap text-muted-foreground outline-none aria-selected:text-foreground
        aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:-bottom-px aria-selected:after:h-0.5
        aria-selected:after:bg-[var(--ink-strong)] focus-visible:outline-2 focus-visible:outline-ring max-sm:h-11">
      {label}
    </button>
  );

  return (<>
    {/* Covers the page behind the sheet, so a press there closes the sheet without acting on what lies below. */}
    {open && overlay && <div aria-hidden="true" className="absolute inset-0 z-30 bg-black/10" onClick={onDismissSheet} />}
    <aside id="component-library" aria-label="Library" hidden={!open}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.stopPropagation();
        onClose(true);
      }}
      className={cn("flex min-h-0 flex-col bg-background", overlay
        ? "absolute inset-x-2 bottom-2 z-40 max-h-[72%] rounded-xl border shadow-float"
        : "w-[246px] shrink-0 border-r")}>
      <div className="flex items-center justify-between gap-2 border-b px-3 pt-1.5">
        <div ref={tabs} role="tablist" aria-label="Library" className="flex gap-3" onKeyDown={moveTab}>
          {tabButton("components", "Components")}
          {tabButton("saved", "Saved circuits")}
        </div>
        <Button variant="ghost" size="icon-sm" className="touch-target" aria-label="Close library" title="Close library"
          onClick={() => onClose(true)}>
          <WorkspaceIcon name="close" size={16} />
        </Button>
      </div>
      <div className="h-2.5 shrink-0" />
      <ComponentsTab hidden={tab !== "components"} search={componentSearch} onPlace={onPlace} onClose={() => onClose(true)} />
      <SavedTab hidden={tab !== "saved"} search={savedSearch} onClose={() => onClose(true)}
        onStarted={() => { if (overlay) onClose(false); }} />
    </aside>
  </>);
}
