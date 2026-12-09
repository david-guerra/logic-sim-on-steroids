import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { DirectPlacements, ResolvedSavedCircuit, SavedCircuitEntry } from "../../../../server/src/companion-protocol";
import { findComponent, type Draft } from "../model/circuit-edits";
import type { DefinitionContext, EditorModel } from "../model/editor-model";
import type { Point } from "../model/layout";
import type { CompanionClient, SavedCircuitBase } from "./companion-client";
import { clearConflictingDraft, type RecoveryBase } from "./draft-recovery";

interface WorkspaceDraft {
  baseline?: Draft;
  saved?: SavedCircuitBase;
  conflict?: RecoveryBase;
  name: string;
  recoveryStored: boolean;
  placements?: DirectPlacements[];
}

interface ParentView {
  draft: WorkspaceDraft;
  scroll: Point;
  dirty: boolean;
}

interface CanvasView {
  scroll: Point;
  focused?: HTMLElement | SVGElement;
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

export function useWorkspaceNavigation(
  model: EditorModel, viewport: RefObject<HTMLDivElement | null>, recoveredBase?: RecoveryBase,
) {
  const [companion, setCompanion] = useState<CompanionClient>();
  const [active, setActive] = useState<WorkspaceDraft>(() => ({
    baseline: model.getState().draft, name: "", conflict: recoveredBase, recoveryStored: Boolean(recoveredBase),
  }));
  const [parents, setParents] = useState<ParentView[]>([]);
  const [pending, setPending] = useState<string>();
  const [navigationError, setNavigationError] = useState<string>();
  const [canvasView, setCanvasView] = useState<CanvasView>();
  const changingDraft = useRef(false);
  const navigating = useRef(false);
  const parent = parents.at(-1);

  useLayoutEffect(() => {
    if (pending || !canvasView) return;
    if (canvasView.focused?.isConnected) canvasView.focused.focus({ preventScroll: true });
    else model.focusSelection();
    viewport.current?.scrollTo(canvasView.scroll.x, canvasView.scroll.y);
    setCanvasView(undefined);
  }, [canvasView, model, pending, viewport]);

  function isActiveDirty() {
    return Boolean(active.conflict) || model.getState().draft !== active.baseline;
  }

  async function changeDraft(action: () => Promise<void>) {
    changingDraft.current = true;
    try {
      await action();
    } finally {
      changingDraft.current = false;
    }
  }

  async function replaceRoot(draft: Draft, context?: DefinitionContext, saved?: SavedCircuitBase) {
    await changeDraft(() => model.openDraft(draft, context));
    for (const { conflict } of [active, ...parents.map((view) => view.draft)]) {
      if (conflict) clearConflictingDraft(conflict);
    }
    setActive({ baseline: model.getState().draft, name: "", saved, recoveryStored: false });
    setParents([]);
    setNavigationError(undefined);
  }

  async function openFromCircuits(client: CompanionClient, id: string) {
    const entry = await client.openResolved(id);
    const { draft, context } = openedCircuit(entry);
    await replaceRoot(draft, context, { ...summary(entry), workspaceId: client.workspaceId });
  }

  function navigate(message: string, action: (scroll: Point) => Promise<Point | undefined>) {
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
      setCanvasView(scroll ? { scroll } : view);
    }, (error: unknown) => {
      setCanvasView(view);
      setNavigationError(error instanceof Error ? error.message : String(error));
    }).finally(() => {
      navigating.current = false;
      setPending(undefined);
    });
    return true;
  }

  function openSelectedSubcircuit() {
    const { draft, selection, interaction } = model.getState();
    if (!companion || selection?.kind !== "component" || interaction.kind !== "idle") return false;
    const placement = findComponent(draft, selection.id);
    if (placement?.type !== "SUBCIRCUIT") return false;
    return navigate("Opening saved circuit…", async (scroll) => {
      model.pauseClock();
      const entry = await companion.openResolved(placement.circuitId);
      const { draft, context } = openedCircuit(entry);
      const dirty = isActiveDirty();
      await changeDraft(() => model.openSubcircuit(placement.id, draft, context));
      setParents((path) => [...path, { draft: active, scroll, dirty }]);
      setActive({
        baseline: model.getState().draft, name: "", recoveryStored: false, placements: entry.placements,
        saved: { ...summary(entry), workspaceId: companion.workspaceId },
      });
      return { x: 0, y: 0 };
    });
  }

  function back() {
    if (!companion || !parent) return;
    navigate("Returning to parent circuit…", async () => {
      await model.settleRename();
      if (isActiveDirty() && !window.confirm("Going back discards the unsaved changes in this draft.")) return;
      await changeDraft(() => model.returnToParent(companion.resolveSubcircuits, parent.draft.saved?.id));
      if (active.conflict) clearConflictingDraft(active.conflict);
      setActive(parent.draft);
      setParents((path) => path.slice(0, -1));
      return parent.scroll;
    });
  }

  return {
    companion, setCompanion, active, setActive, saved: active.saved, changingDraft, navigating,
    isActiveDirty, hasDirtyParent: parents.some(({ dirty }) => dirty),
    openFromCircuits, replaceRoot, openSelectedSubcircuit, back, pending, navigationError,
    parentName: parent && (parent.draft.saved?.name ?? parent.draft.conflict?.name ?? "Untitled circuit"),
  };
}
