import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { DirectPlacements, ResolvedSavedCircuit, SavedCircuitEntry } from "../../../../server/src/companion-protocol";
import { findComponent, type Draft } from "../model/circuit-edits";
import type { DefinitionContext, DraftSession, EditorModel, EditorState } from "../model/editor-model";
import { createHalfAdderDraft } from "../model/half-adder";
import type { Point } from "../model/layout";
import type { CompanionClient, SavedCircuitBase } from "./companion-client";
import { clearConflictingDraft, type RecoveredDraft, type RecoveryBase } from "./draft-recovery";

const unverifiedDraft = Symbol("unverified recovery draft");
type DraftKey = string | typeof unverifiedDraft | undefined;

interface DraftMetadata {
  circuitId?: string;
  baseline?: Draft;
  exampleNetlist?: Draft["netlist"];
  saved?: SavedCircuitBase;
  conflict?: RecoveryBase;
  name: string;
  recoveryStored: boolean;
  placements?: DirectPlacements[];
}

interface ParentView {
  draft: DraftMetadata;
  scroll: Point;
}

interface InactiveDraft extends ParentView {
  session: DraftSession;
  definitions: DefinitionContext["definitions"];
}

interface CanvasView {
  scroll: Point;
  focused?: HTMLElement | SVGElement;
  focusInput?: string;
}

export interface DraftTarget {
  key: DraftKey;
  openLatest?: boolean;
  missing?: boolean;
}

function draftKey(draft: DraftMetadata): DraftKey {
  return draft.circuitId ?? (draft.conflict ? unverifiedDraft : undefined);
}

function recoveredMetadata(base: RecoveryBase, draft: Draft): DraftMetadata {
  return {
    circuitId: base.workspaceId ? base.id : undefined,
    baseline: draft, name: "", conflict: base, recoveryStored: true,
  };
}

export function summary({ name, circuit: { id, revision } }: SavedCircuitEntry) {
  return { name, id, revision };
}

function openedCircuit({ circuit, definitions }: ResolvedSavedCircuit) {
  return {
    draft: { netlist: circuit.netlist, positions: new Map(Object.entries(circuit.positions)) },
    context: { definitions, rootId: circuit.id },
  };
}

function draftIsDirty(active: DraftMetadata, draft: Draft) {
  return Boolean(active.conflict) || draft !== active.baseline;
}

export function pristineBlankDraft({ draft, interaction, canUndo, canRedo }: EditorState) {
  if (interaction.kind === "idle" && !canUndo && !canRedo && draft.netlist.components.length === 0) return draft;
}

function newDraft(baseline: Draft, example = false): DraftMetadata {
  return { baseline, name: "", recoveryStored: false, exampleNetlist: example ? baseline.netlist : undefined };
}

export function detachSavedCircuit(draft: DraftMetadata) {
  if (!draft.saved || draft.conflict) return draft;
  return { ...draft, name: draft.saved.name, saved: undefined, baseline: undefined, placements: undefined };
}

function savedDraft(entry: ResolvedSavedCircuit, client: CompanionClient, baseline: Draft): DraftMetadata {
  return {
    circuitId: entry.circuit.id, baseline, name: "", recoveryStored: false, placements: entry.placements,
    saved: { ...summary(entry), workspaceId: client.workspaceId },
  };
}

export function useWorkspaceNavigation(
  model: EditorModel, viewport: RefObject<HTMLDivElement | null>, initialWorkspaceId: string | undefined,
  restored: RecoveredDraft | undefined, recoveries: RecoveredDraft[],
  initialExample: boolean, initialNavigationError?: string,
) {
  const [companion, setCompanion] = useState<CompanionClient>();
  const workspaceId = useRef(initialWorkspaceId);
  const [active, setActive] = useState<DraftMetadata>(() => restored
    ? recoveredMetadata(restored.base, model.getState().draft)
    : newDraft(model.getState().draft, initialExample));
  const [parents, setParents] = useState<ParentView[]>([]);
  const [inactiveDrafts, setInactiveDrafts] = useState<ReadonlyMap<DraftKey, InactiveDraft>>(() => new Map(
    recoveries.map(({ base, draft, context }) => {
      const metadata = recoveredMetadata(base, draft);
      return [draftKey(metadata), {
        draft: metadata, definitions: context.definitions, scroll: { x: 0, y: 0 },
        session: { draft, selection: undefined, inputs: {}, undoSteps: [], redoSteps: [] },
      }];
    }),
  ));
  const [pending, setPending] = useState<string>();
  const [navigationError, setNavigationError] = useState(initialNavigationError);
  const [canvasView, setCanvasView] = useState<CanvasView>();
  const changingDraft = useRef(false);
  const navigating = useRef(false);
  const parent = parents.at(-1);

  useLayoutEffect(() => {
    if (pending || !canvasView) return;
    if (canvasView.focusInput) model.focusInput(canvasView.focusInput);
    else if (canvasView.focused?.isConnected) canvasView.focused.focus({ preventScroll: true });
    else model.focusSelection();
    viewport.current?.scrollTo(canvasView.scroll.x, canvasView.scroll.y);
    setCanvasView(undefined);
  }, [canvasView, model, pending, viewport]);

  function isActiveDirty() {
    return draftIsDirty(active, model.getState().draft);
  }

  async function changeDraft(action: () => Promise<void>) {
    changingDraft.current = true;
    try {
      await action();
    } finally {
      changingDraft.current = false;
    }
  }

  async function resetWorkspace() {
    await changeDraft(() => model.openDraft({ netlist: { components: [], wires: [] }, positions: new Map() }));
    for (const { conflict } of [active, ...Array.from(inactiveDrafts.values(), (view) => view.draft)]) {
      if (conflict) clearConflictingDraft(conflict);
    }
    setActive(newDraft(model.getState().draft));
    setInactiveDrafts(new Map());
    setParents([]);
    setNavigationError(undefined);
  }

  async function captureActive() {
    const { scrollLeft = 0, scrollTop = 0 } = viewport.current ?? {};
    const session = await model.captureDraft();
    const { definitions } = model.getState();
    return { draft: active, session, definitions, scroll: { x: scrollLeft, y: scrollTop } };
  }

  function activateDraft(next: DraftMetadata, previous: InactiveDraft) {
    const previousKey = draftKey(previous.draft);
    const nextKey = draftKey(next);
    const keepPrevious = previousKey !== nextKey && draftIsDirty(previous.draft, previous.session.draft);
    setInactiveDrafts((current) => {
      if (!keepPrevious && !current.has(nextKey)) return current;
      const drafts = new Map(current);
      if (keepPrevious) drafts.set(previousKey, previous);
      drafts.delete(nextKey);
      return drafts;
    });
    setActive(next);
  }

  async function openFromCircuits(client: CompanionClient | undefined, { key, openLatest = false, missing = false }: DraftTarget) {
    const previous = await captureActive();
    const retained = openLatest ? undefined : key === draftKey(active)
      ? (draftIsDirty(active, previous.session.draft) ? previous : undefined)
      : inactiveDrafts.get(key);
    if (retained) {
      const { conflict, circuitId } = retained.draft;
      const resolve = client && (!conflict || conflict.workspaceId === client.workspaceId)
        ? client.resolveSubcircuits : async () => retained.definitions;
      await changeDraft(() => model.reopenDraft(retained.session, resolve, circuitId));
      activateDraft(missing ? detachSavedCircuit(retained.draft) : retained.draft, previous);
    } else {
      if (!client || typeof key !== "string") return;
      const entry = await client.openResolved(key);
      const { draft, context } = openedCircuit(entry);
      await changeDraft(() => model.openDraft(draft, context));
      if (openLatest && active.conflict) clearConflictingDraft(active.conflict);
      activateDraft(savedDraft(entry, client, model.getState().draft), previous);
    }
    setParents([]);
    setNavigationError(undefined);
    setCanvasView({ scroll: retained?.scroll ?? { x: 0, y: 0 } });
  }

  function navigate(message: string, action: (scroll: Point) => Promise<Point>, focusInput?: string) {
    if (navigating.current) return false;
    navigating.current = true;
    const { scrollLeft = 0, scrollTop = 0 } = viewport.current ?? {};
    const focused = document.activeElement;
    const view = {
      scroll: { x: scrollLeft, y: scrollTop },
      focused: focused instanceof HTMLElement || focused instanceof SVGElement ? focused : undefined,
    };
    setPending(message);
    setNavigationError(undefined);
    void action(view.scroll).then((scroll) => {
      setCanvasView({ scroll, focusInput });
    }, (error: unknown) => {
      setCanvasView(view);
      setNavigationError(error instanceof Error ? error.message : String(error));
    }).finally(() => {
      navigating.current = false;
      setPending(undefined);
    });
    return true;
  }

  function canOpenHalfAdder(draft: Draft | undefined) {
    return draft !== undefined && !active.circuitId && !draftIsDirty(active, draft);
  }

  function openHalfAdder() {
    if (!canOpenHalfAdder(pristineBlankDraft(model.getState()))) return false;
    return navigate("Opening half adder…", async () => {
      await changeDraft(() => model.openDraft(createHalfAdderDraft()));
      setActive(newDraft(model.getState().draft, true));
      return { x: 0, y: 0 };
    }, "A");
  }

  function openSelectedSubcircuit() {
    const { draft, selection, interaction } = model.getState();
    if (!companion || selection?.kind !== "component" || interaction.kind !== "idle") return false;
    const placement = findComponent(draft, selection.id);
    if (placement?.type !== "SUBCIRCUIT") return false;
    return navigate("Opening saved circuit…", async (scroll) => {
      model.pauseClock();
      if (active.circuitId === placement.circuitId || parents.some(({ draft }) => draft.circuitId === placement.circuitId)) {
        throw new Error("This circuit is already open in the current path. Use Back to return to its draft.");
      }
      const previous = await captureActive();
      const entry = await companion.openResolved(placement.circuitId);
      const retained = inactiveDrafts.get(placement.circuitId);
      if (retained) {
        await changeDraft(() => model.reopenDraft(retained.session, companion.resolveSubcircuits, placement.circuitId, placement.id));
        activateDraft({ ...retained.draft, placements: entry.placements }, previous);
      } else {
        const { draft, context } = openedCircuit(entry);
        await changeDraft(() => model.openSubcircuit(placement.id, draft, context));
        activateDraft(savedDraft(entry, companion, model.getState().draft), previous);
      }
      setParents((path) => [...path, { draft: active, scroll }]);
      return retained?.scroll ?? { x: 0, y: 0 };
    });
  }

  function back() {
    if (!companion || !parent) return;
    navigate("Returning to parent circuit…", async () => {
      const previous = await captureActive();
      await changeDraft(() => model.returnToParent(companion.resolveSubcircuits, parent.draft.saved?.id));
      activateDraft(parent.draft, previous);
      setParents((path) => path.slice(0, -1));
      return parent.scroll;
    });
  }

  return {
    companion, setCompanion, workspaceId, active, setActive, saved: active.saved, changingDraft, navigating,
    isActiveDirty, inactiveDrafts,
    openFromCircuits, resetWorkspace, openSelectedSubcircuit, back, pending, navigationError,
    canOpenHalfAdder, openHalfAdder,
    parentName: parent && (parent.draft.saved?.name ?? parent.draft.conflict?.name ?? "Untitled circuit"),
  };
}
