import type { AuthoringCircuit } from "../../../../engine/types";
import type { SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import type { Draft } from "../model/circuit-edits";
import type { DefinitionContext } from "../model/editor-model";
import type { Point } from "../model/layout";

const key = "logic-sim-conflicting-draft-v1";

interface RecoveredDraft {
  base: SavedCircuitSummary;
  draft: Draft;
  context: DefinitionContext;
}

interface StoredDraft {
  base: SavedCircuitSummary;
  netlist: AuthoringCircuit;
  positions: Record<string, Point>;
  definitions?: DefinitionContext["definitions"];
}

export function readConflictingDraft(): RecoveredDraft | undefined {
  try {
    const stored = sessionStorage.getItem(key);
    if (!stored) return;
    const { base, netlist, positions, definitions = {} } = JSON.parse(stored) as StoredDraft;
    if (typeof base.id !== "string" || typeof base.name !== "string" || typeof base.revision !== "string") return;
    const layout = new Map(Object.entries(positions));
    if (!netlist.components.every(({ id }) => {
      const point = layout.get(id);
      return point && Number.isFinite(point.x) && Number.isFinite(point.y);
    })) return;
    return { base, draft: { netlist, positions: layout }, context: { definitions, rootId: base.id } };
  } catch {
    return undefined;
  }
}

export function storeConflictingDraft(
  base: SavedCircuitSummary,
  { draft: { netlist, positions }, definitions }: { draft: Draft } & DefinitionContext,
): boolean {
  try {
    // Recovery can restore this draft before the browser pairs with the companion again.
    const stored: StoredDraft = { base, netlist, positions: Object.fromEntries(positions), definitions };
    sessionStorage.setItem(key, JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
}

export function clearConflictingDraft() {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // The tab may have storage disabled.
  }
}
