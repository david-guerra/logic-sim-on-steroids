import { afterEach, expect, test, vi } from "vitest";
import { clearConflictingDraft, readConflictingDraft, storeConflictingDraft } from "./draft-recovery";

afterEach(() => vi.unstubAllGlobals());

test("a conflict in a child leaves the parent's stored recovery draft available", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const parent = { id: "cpu", name: "CPU", revision: "a", workspaceId: "workspace" };
  const child = { id: "program", name: "CPU Program", revision: "b", workspaceId: "workspace" };
  const data = {
    draft: { netlist: { components: [], wires: [] }, positions: new Map() },
    definitions: {},
  };
  expect(storeConflictingDraft(parent, data)).toBe(true);
  expect(storeConflictingDraft(child, data)).toBe(false);
  clearConflictingDraft(child);
  expect(readConflictingDraft()?.base).toEqual(parent);
  clearConflictingDraft(parent);
  expect(storeConflictingDraft(child, data)).toBe(true);
  expect(readConflictingDraft()?.base).toEqual(child);
});
