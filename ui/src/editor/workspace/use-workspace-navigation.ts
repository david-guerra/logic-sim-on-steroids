import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { DirectPlacements, ResolvedSavedCircuit, SavedCircuitEntry } from "../../../../server/src/companion-protocol";
import { findComponent, type Draft } from "../model/circuit-edits";
import type { DefinitionContext, DraftSession, EditorModel, EditorState } from "../model/editor-model";
import { createHalfAdderDraft } from "../model/half-adder";
import { CanvasView } from "../canvas/canvas-view";
import type { Framing } from "../canvas/framing";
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

interface InactiveDraft {
  draft: DraftMetadata;
  session: DraftSession;
  definitions: DefinitionContext["definitions"];
}

interface PendingView {
  framing?: Framing;
  focused?: HTMLElement | SVGElement;
  focusInput?: string;
  /** The same drawing stays on screen, so its view stays as it is. */
  keepView?: boolean;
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
  const [camera] = useState(() => new CanvasView(viewport));
  const [companion, setCompanion] = useState<CompanionClient>();
  const workspaceId = useRef(initialWorkspaceId);
  const workspaceDialog = useRef<() => void>(() => undefined);
  const [savedGeneration, setSavedGeneration] = useState(0);
  const [active, setActive] = useState<DraftMetadata>(() => restored
    ? recoveredMetadata(restored.base, model.getState().draft)
    : newDraft(model.getState().draft, initialExample));
  const [parents, setParents] = useState<DraftMetadata[]>([]);
  const [inactiveDrafts, setInactiveDrafts] = useState<ReadonlyMap<DraftKey, InactiveDraft>>(() => new Map(
    recoveries.map(({ base, draft, context }) => {
      const metadata = recoveredMetadata(base, draft);
      return [draftKey(metadata), {
        draft: metadata, definitions: context.definitions,
        session: { draft, selection: undefined, inputs: {}, undoSteps: [], redoSteps: [] },
      }];
    }),
  ));
  const [pending, setPending] = useState<string>();
  const [navigationError, setNavigationError] = useState(initialNavigationError);
  const [canvasView, setCanvasView] = useState<PendingView>();
  /**
   * The pan and zoom each browser draft had when the editor last left it, kept while the tab stays in this circuit
   * workspace. A draft without one fits its circuit when it opens. Views are never saved or recovered.
   */
  const draftFramings = useRef(new Map<DraftKey, Framing>());
  const changingDraft = useRef(false);
  const navigating = useRef(false);
  const parent = parents.at(-1);

  useLayoutEffect(() => {
    if (pending || !canvasView) return;
    if (canvasView.focusInput) model.focusInput(canvasView.focusInput);
    else if (canvasView.focused?.isConnected) canvasView.focused.focus({ preventScroll: true });
    else model.focusSelection();
    if (!canvasView.keepView) camera.restore(canvasView.framing);
    setCanvasView(undefined);
  }, [canvasView, model, pending, camera]);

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
    draftFramings.current.clear();
    setCanvasView({});
    setInactiveDrafts(new Map());
    setParents([]);
    setNavigationError(undefined);
  }

  /** Keeps the active draft and its view so the editor can return to them. */
  async function captureActive(): Promise<InactiveDraft> {
    draftFramings.current.set(draftKey(active), camera.capture());
    const session = await model.captureDraft();
    const { definitions } = model.getState();
    return { draft: active, session, definitions };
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
    // The latest saved revision replaces the discarded recovery draft, so it opens fitted.
    if (openLatest) draftFramings.current.delete(key);
    setParents([]);
    setNavigationError(undefined);
    setCanvasView({ framing: draftFramings.current.get(key) });
  }

  function hasDirtyUntitled() {
    return draftKey(active) === undefined ? isActiveDirty() : inactiveDrafts.has(undefined);
  }

  /** Replaces only the single untitled slot after its explicit discard confirmation. */
  async function startNewDraft(discardUntitled = false) {
    await model.settleRename();
    if (hasDirtyUntitled() && !discardUntitled) return false;
    const previous = await captureActive();
    await changeDraft(() => model.openDraft({ netlist: { components: [], wires: [] }, positions: new Map() }));
    activateDraft(newDraft(model.getState().draft), previous);
    draftFramings.current.delete(undefined);
    setParents([]);
    setNavigationError(undefined);
    setCanvasView({});
    return true;
  }

  /** A copy gets a new identity while the original dirty draft stays available. */
  async function activateCopy(entry: SavedCircuitEntry, client: CompanionClient) {
    const previous = await captureActive();
    const { definitions } = model.getState();
    await changeDraft(() => model.openDraft(previous.session.draft, { definitions, rootId: entry.circuit.id }));
    activateDraft({ circuitId: entry.circuit.id, baseline: model.getState().draft, name: "", recoveryStored: false,
      saved: { ...summary(entry), workspaceId: client.workspaceId } }, previous);
    setParents([]);
    setNavigationError(undefined);
    setCanvasView({ keepView: true });
  }

  /** Runs a navigation that resolves to the view to show, or none to fit. A failure returns to the current view. */
  function navigate(message: string, action: () => Promise<Framing | undefined>, focusInput?: string) {
    if (navigating.current) return false;
    navigating.current = true;
    const focused = document.activeElement;
    const view = {
      framing: camera.capture(),
      focused: focused instanceof HTMLElement || focused instanceof SVGElement ? focused : undefined,
    };
    setPending(message);
    setNavigationError(undefined);
    void action().then((framing) => {
      setCanvasView({ framing, focusInput });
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
      return undefined;
    }, "A");
  }

  function openSelectedSubcircuit() {
    const { draft, selection, interaction } = model.getState();
    if (!companion || selection?.kind !== "component" || interaction.kind !== "idle") return false;
    const placement = findComponent(draft, selection.id);
    if (placement?.type !== "SUBCIRCUIT") return false;
    return navigate("Opening saved circuit…", async () => {
      model.pauseClock();
      if (active.circuitId === placement.circuitId || parents.some((draft) => draft.circuitId === placement.circuitId)) {
        throw new Error("This circuit is already open in the current path. Use Back to return to its draft.");
      }
      const previous = await captureActive();
      const entry = await companion.openResolved(placement.circuitId);
      const retained = inactiveDrafts.get(placement.circuitId);
      let opened: DraftMetadata;
      if (retained) {
        await changeDraft(() => model.reopenDraft(retained.session, companion.resolveSubcircuits, placement.circuitId, placement.id));
        opened = { ...retained.draft, placements: entry.placements };
      } else {
        const { draft, context } = openedCircuit(entry);
        await changeDraft(() => model.openSubcircuit(placement.id, draft, context));
        opened = savedDraft(entry, companion, model.getState().draft);
      }
      activateDraft(opened, previous);
      setParents((path) => [...path, active]);
      // Every placement of a saved circuit shares its draft, so they share its view too.
      return draftFramings.current.get(draftKey(opened));
    });
  }

  function back() {
    if (!companion || !parent) return;
    navigate("Returning to parent circuit…", async () => {
      const previous = await captureActive();
      await changeDraft(() => model.returnToParent(companion.resolveSubcircuits, parent.saved?.id));
      activateDraft(parent, previous);
      setParents((path) => path.slice(0, -1));
      return draftFramings.current.get(draftKey(parent));
    });
  }

  return {
    camera, companion, setCompanion, workspaceId, workspaceDialog, savedGeneration,
    savedCircuitsChanged: () => setSavedGeneration((value) => value + 1), active, setActive, saved: active.saved, changingDraft, navigating,
    isActiveDirty, inactiveDrafts,
    openFromCircuits, resetWorkspace, openSelectedSubcircuit, back, pending, setPending, navigationError,
    canOpenHalfAdder, openHalfAdder, hasDirtyUntitled, startNewDraft, activateCopy,
    parentName: parent && (parent.saved?.name ?? parent.conflict?.name ?? "Untitled circuit"),
  };
}
