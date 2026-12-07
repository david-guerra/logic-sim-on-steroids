import type { CircuitContents, SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import type { Draft } from "../model/circuit-edits";

const key = "logic-sim-conflicting-draft-v1";

export function readConflictingDraft(): { base: SavedCircuitSummary; draft: Draft } | undefined {
  try {
    const stored = sessionStorage.getItem(key);
    if (!stored) return;
    const { base, netlist, positions } = JSON.parse(stored) as CircuitContents & { base: SavedCircuitSummary };
    if (typeof base.id !== "string" || typeof base.name !== "string" || typeof base.revision !== "string") return;
    const layout = new Map(Object.entries(positions));
    if (!netlist.components.every(({ id }) => {
      const point = layout.get(id);
      return point && Number.isFinite(point.x) && Number.isFinite(point.y);
    })) return;
    return { base, draft: { netlist, positions: layout } };
  } catch {
    return undefined;
  }
}

export function storeConflictingDraft(base: SavedCircuitSummary, { netlist, positions }: Draft): boolean {
  try {
    sessionStorage.setItem(key, JSON.stringify({ base, netlist, positions: Object.fromEntries(positions) }));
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
