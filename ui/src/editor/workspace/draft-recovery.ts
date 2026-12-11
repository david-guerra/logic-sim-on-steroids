import type { AuthoringCircuit } from "../../../../engine/types";
import type { SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import type { Draft } from "../model/circuit-edits";
import type { DefinitionContext } from "../model/editor-model";
import type { Point } from "../model/layout";

const legacyKey = "logic-sim-conflicting-draft-v1";
const recoveryPrefix = "logic-sim-conflicting-draft-v2:";

export interface RecoveryBase extends SavedCircuitSummary {
  workspaceId?: string;
}

export interface RecoveredDraft {
  base: RecoveryBase;
  draft: Draft;
  context: DefinitionContext;
}

interface StoredDraft {
  base: RecoveryBase;
  netlist: AuthoringCircuit;
  positions: Record<string, Point>;
  definitions?: DefinitionContext["definitions"];
}

function recoveryKey({ workspaceId, id, revision }: RecoveryBase) {
  return recoveryPrefix + JSON.stringify([workspaceId, id, revision]);
}

function decodeRecovery(stored: string | null): RecoveredDraft | undefined {
  try {
    if (!stored) return;
    const { base, netlist, positions, definitions = {} } = JSON.parse(stored) as StoredDraft;
    if (typeof base.id !== "string" || typeof base.name !== "string" || typeof base.revision !== "string") return;
    const layout = new Map(Object.entries(positions));
    if (!netlist.components.every(({ id }) => {
      const point = layout.get(id);
      return point && Number.isFinite(point.x) && Number.isFinite(point.y);
    })) return;
    const workspaceId = typeof base.workspaceId === "string" && base.workspaceId.trim() ? base.workspaceId : undefined;
    return {
      base: { ...base, workspaceId },
      draft: { netlist, positions: layout },
      context: { definitions, rootId: workspaceId ? base.id : undefined },
    };
  } catch {
    return undefined;
  }
}

export function readConflictingDrafts(): RecoveredDraft[] {
  const drafts = new Map<string, RecoveredDraft>();
  try {
    const legacy = decodeRecovery(sessionStorage.getItem(legacyKey));
    if (legacy) drafts.set(recoveryKey(legacy.base), legacy);
    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index);
      if (!key?.startsWith(recoveryPrefix)) continue;
      const recovery = decodeRecovery(sessionStorage.getItem(key));
      if (recovery && recoveryKey(recovery.base) === key) drafts.set(key, recovery);
    }
  } catch {
    // The tab may have storage disabled.
  }
  return [...drafts.values()];
}

export function storeConflictingDraft(
  base: RecoveryBase,
  { draft: { netlist, positions }, definitions }: { draft: Draft } & DefinitionContext,
): boolean {
  try {
    // Recovery can restore this draft before the browser pairs with the companion again.
    const stored: StoredDraft = { base, netlist, positions: Object.fromEntries(positions), definitions };
    sessionStorage.setItem(recoveryKey(base), JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
}

export function clearConflictingDraft(base: RecoveryBase) {
  try {
    const key = recoveryKey(base);
    const legacy = decodeRecovery(sessionStorage.getItem(legacyKey));
    if (legacy && recoveryKey(legacy.base) === key) sessionStorage.removeItem(legacyKey);
    sessionStorage.removeItem(key);
  } catch {
    // The tab may have storage disabled.
  }
}
