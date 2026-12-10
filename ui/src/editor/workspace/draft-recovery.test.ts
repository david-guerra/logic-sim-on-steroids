import { afterEach, expect, test, vi } from "vitest";
import { clearConflictingDraft, readConflictingDrafts, storeConflictingDraft } from "./draft-recovery";

afterEach(() => vi.unstubAllGlobals());

test("recovering one conflict leaves other base revisions and workspaces available", () => {
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    get length() { return storage.size; },
    key: (index: number) => Array.from(storage.keys())[index] ?? null,
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const parent = { id: "cpu", name: "CPU", revision: "a", workspaceId: "workspace" };
  const child = { id: "program", name: "CPU Program", revision: "b", workspaceId: "workspace" };
  const otherRevision = { ...child, revision: "c" };
  const otherWorkspace = { ...child, workspaceId: "copy" };
  const data = {
    draft: { netlist: { components: [], wires: [] }, positions: new Map() },
    definitions: {},
  };
  expect(storeConflictingDraft(parent, data)).toBe(true);
  expect(storeConflictingDraft(child, data)).toBe(true);
  expect(storeConflictingDraft(otherRevision, data)).toBe(true);
  expect(storeConflictingDraft(otherWorkspace, data)).toBe(true);
  clearConflictingDraft(child);
  const pending = readConflictingDrafts().map(({ base }) => base);
  expect(pending).toHaveLength(3);
  expect(pending).toEqual(expect.arrayContaining([parent, otherRevision, otherWorkspace]));
});
