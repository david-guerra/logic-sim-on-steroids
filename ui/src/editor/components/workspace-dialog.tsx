import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SavedCircuitEntry, SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import { connectCompanion, SaveConflict, type CompanionClient } from "../workspace/companion-client";
import { clearConflictingDraft, storeConflictingDraft } from "../workspace/draft-recovery";
import { detachSavedCircuit, summary, type DraftTarget } from "../workspace/use-workspace-navigation";
import { useEditor, useEditorView } from "./editor-context";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function WorkspaceDialog({ buttonClassName }: { buttonClassName: string }) {
  const { model, workspace } = useEditorView();
  const { companion, setCompanion, workspaceId, active, setActive, inactiveDrafts, changingDraft } = workspace;
  const { saved, name, conflict, recoveryStored } = active;
  const hasComponents = useEditor((state) => state.draft.netlist.components.length > 0);
  const activeIsDirty = useSyncExternalStore(model.subscribe, workspace.isActiveDirty);
  const hasUnsavedChanges = activeIsDirty || inactiveDrafts.size > 0;
  const dialog = useRef<HTMLDialogElement>(null);
  const [pairingCode, setPairingCode] = useState("");
  const [circuits, setCircuits] = useState<SavedCircuitSummary[]>([]);
  const [openingLatest, setOpeningLatest] = useState(false);
  const [switchTarget, setSwitchTarget] = useState<CompanionClient>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string }>();
  const updating = conflict ? undefined : saved;
  const latest = conflict?.workspaceId && conflict.workspaceId === companion?.workspaceId
    ? circuits.find(({ id }) => id === conflict.id) : undefined;

  useLayoutEffect(() => {
    if (!hasUnsavedChanges) return;
    function warnBeforeLeaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [hasUnsavedChanges]);

  useLayoutEffect(() => {
    if (!conflict) return;
    let { draft, definitions } = model.getState();
    return model.subscribe(() => {
      if (changingDraft.current) return;
      const state = model.getState();
      if (state.draft === draft && state.definitions === definitions) return;
      ({ draft, definitions } = state);
      const recoveryStored = storeConflictingDraft(conflict, state);
      setActive((current) => current.conflict === conflict ? { ...current, recoveryStored } : current);
    });
  }, [changingDraft, conflict, model, setActive]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setFeedback(undefined);
    try {
      await action();
    } catch (error) {
      setFeedback({ kind: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusy(false);
    }
  }

  function show() {
    setFeedback(undefined);
    setOpeningLatest(false);
    setSwitchTarget(undefined);
    dialog.current?.showModal();
    if (companion) void perform(async () => setCircuits(await companion.list()));
  }

  async function activateWorkspace(client: CompanionClient, switchingWorkspaces: boolean) {
    const available = await client.list();
    if (switchingWorkspaces) {
      await workspace.resetWorkspace();
    } else if (updating && !available.some(({ id }) => id === updating.id)) {
      setActive(detachSavedCircuit);
    }
    workspaceId.current = client.workspaceId;
    setCircuits(available);
    setCompanion(client);
    setPairingCode("");
    setSwitchTarget(undefined);
    if (conflict?.workspaceId === client.workspaceId) await model.refreshSubcircuits(client.resolveSubcircuits, conflict.id);
  }

  function connect() {
    void perform(async () => {
      const client = await connectCompanion(pairingCode.trim());
      const switchingWorkspaces = workspaceId.current !== undefined && workspaceId.current !== client.workspaceId;
      if (switchingWorkspaces) {
        await model.settleRename();
        if (workspace.isActiveDirty() || inactiveDrafts.size > 0) {
          setPairingCode("");
          setSwitchTarget(client);
          return;
        }
      }
      await activateWorkspace(client, switchingWorkspaces);
    });
  }

  function save() {
    if (!companion) return;
    void perform(async () => {
      await model.settleRename();
      const state = model.getState();
      const { draft } = state;
      const { netlist } = draft;
      const contents = { netlist, positions: Object.fromEntries(draft.positions) };
      let entry: SavedCircuitEntry;
      try {
        entry = updating ? await companion.update(updating, contents) : await companion.create(name, contents);
      } catch (error) {
        if (!(error instanceof SaveConflict) || !updating) throw error;
        const recoveryStored = storeConflictingDraft(updating, state);
        setActive({ ...active, conflict: updating, name: "", recoveryStored });
        setOpeningLatest(false);
        return;
      }
      const current = summary(entry);
      if (conflict) clearConflictingDraft(conflict);
      setActive({
        circuitId: current.id, baseline: draft, saved: { ...current, workspaceId: companion.workspaceId },
        name: "", recoveryStored: false, placements: updating ? active.placements : undefined,
        exampleNetlist: active.exampleNetlist,
      });
      setOpeningLatest(false);
      setCircuits((list) => [...list.filter(({ id }) => id !== current.id), current]
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)));
      setFeedback({ kind: "success", message: `Saved ${current.name}.` });
    });
  }

  function open(target: DraftTarget) {
    void perform(async () => {
      await workspace.openFromCircuits(companion, target);
      dialog.current?.close();
    });
  }

  const draftsWithoutSavedRow = Array.from(inactiveDrafts)
    .filter(([, { draft }]) => (companion || draft.conflict) && !circuits.some(({ id }) => id === draft.circuitId));

  return (
    <>
      <Button
        variant="outline" className={buttonClassName} id="workspace-toggle" aria-haspopup="dialog"
        aria-controls="workspace-dialog" onClick={show}
      >
        Circuits
      </Button>
      <dialog
        id="workspace-dialog" ref={dialog} aria-labelledby="workspace-title"
        onCancel={(event) => { if (busy) event.preventDefault(); }}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-lg border bg-background p-5 text-foreground shadow-float backdrop:bg-black/40"
      >
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id="workspace-title" className="text-sm font-semibold">Circuit workspace</h2>
          <Button
            variant="ghost" size="sm" id="workspace-close" disabled={busy} onClick={() => dialog.current?.close()}
          >
            Close
          </Button>
        </div>
        {conflict ? (
          <div className="mb-4 grid gap-2 rounded-md border p-3">
            <p id={feedback?.kind === "error" ? undefined : "workspace-error"} role="alert" className="report-error break-words">
              Save conflict. {conflict.workspaceId
                ? `${conflict.name} changed in the workspace.`
                : `The original workspace for ${conflict.name} could not be verified.`} {recoveryStored
                ? "Your draft stays in this tab when you reload."
                : "Keep this tab open to retain your current draft."}
            </p>
            {!conflict.workspaceId && !companion && (
              <p>Pair with the updated companion to save this draft as a new circuit.</p>
            )}
            {latest ? (
              <Button variant="outline" size="sm" className="justify-self-start" disabled={busy} onClick={() => setOpeningLatest(true)}>
                Open latest saved revision
              </Button>
            ) : null}
          </div>
        ) : null}
        {companion ? (
          <>
            {openingLatest && latest ? (
              <div className="mb-3 rounded-md border p-3">
                <p className="mb-2">Opening the latest saved revision of {latest.name} discards this recovery draft.</p>
                <Button size="sm" disabled={busy} onClick={() => open({ key: latest.id, openLatest: true })}>Discard and open</Button>
                <Button size="sm" variant="ghost" disabled={busy} autoFocus onClick={() => setOpeningLatest(false)}>Keep editing</Button>
              </div>
            ) : null}
            <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); save(); }}>
              {updating ? (
                <p className="break-all font-medium" title={updating.id}>{updating.name}</p>
              ) : (
                <>
                  <label htmlFor="circuit-name">Circuit name</label>
                  <Input id="circuit-name" placeholder="half-adder" maxLength={80} value={name} disabled={busy}
                    onChange={(event) => {
                      const name = event.target.value;
                      setActive((current) => ({ ...current, name }));
                    }} />
                </>
              )}
              <p id="workspace-draft-status" className="text-xs text-muted-foreground" role="status">
                {activeIsDirty ? "Unsaved changes" : updating ? "Saved" : "Not saved"}
              </p>
              <Button id="workspace-save" className="justify-self-start" disabled={busy || !hasComponents || (!updating && !name.trim())}>
                {updating ? "Save changes" : conflict ? "Save draft as new circuit" : "Save circuit"}
              </Button>
            </form>
            <section aria-labelledby="saved-circuits-title" className="mt-4 border-t pt-4">
              <h3 id="saved-circuits-title" className="font-semibold">Saved circuits</h3>
              {circuits.length === 0 ? <p className="mt-2 text-muted-foreground">No saved circuits yet.</p> : (
                <ul className="mt-2 grid gap-1">
                  {circuits.map(({ id, name }) => {
                    const draftConflict = id === active.circuitId ? conflict : inactiveDrafts.get(id)?.draft.conflict;
                    const dirty = (id === active.circuitId && activeIsDirty) || inactiveDrafts.has(id);
                    return (
                      <li key={id} className="flex items-center gap-2">
                        <Button
                          variant="outline" className="h-auto w-full justify-start whitespace-normal break-all text-left"
                          data-circuit-id={id} disabled={busy} onClick={() => open({ key: id })}
                          aria-describedby={dirty ? `draft-${id}` : undefined}
                        >
                          Open {name}
                        </Button>
                        {dirty && <span id={`draft-${id}`} className="shrink-0 text-xs text-muted-foreground">
                          {draftConflict ? "Save conflict" : "Unsaved changes"}
                        </span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            <Button id="workspace-disconnect" className="mt-3" variant="ghost" size="sm" disabled={busy} onClick={() => {
              setCompanion(undefined);
              setCircuits([]);
              setOpeningLatest(false);
              setFeedback(undefined);
            }}>
              Disconnect
            </Button>
          </>
        ) : switchTarget ? (
          <div className="grid gap-2">
            <p>This companion serves a different circuit workspace. Switching discards your unsaved drafts.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => void perform(() => activateWorkspace(switchTarget, true))}>
                Discard and switch
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} autoFocus onClick={() => {
                setSwitchTarget(undefined);
                setFeedback({ kind: "success", message: "Draft kept. Reconnect to its original workspace to save changes." });
              }}>
                Keep draft
              </Button>
            </div>
          </div>
        ) : (
          <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); connect(); }}>
            <p className="text-muted-foreground">
              <a href="./index.html#save-circuits" target="_blank" rel="noopener" className="underline underline-offset-2">
                Save circuits to a folder (opens in a new tab)
              </a>. Paste the pairing code from your terminal. Allow Firefox to access device apps and services if prompted.
            </p>
            <label htmlFor="pairing-code">Pairing code</label>
            <Input id="pairing-code" type="password" autoComplete="off" disabled={busy} value={pairingCode}
              onChange={(event) => setPairingCode(event.target.value)} />
            <Button id="workspace-connect" className="justify-self-start" disabled={busy || !pairingCode.trim()}>
              {busy ? "Connecting…" : "Connect"}
            </Button>
          </form>
        )}
        {draftsWithoutSavedRow.length > 0 && !switchTarget && (
          <section aria-labelledby="unsaved-drafts-title" className="mt-4 border-t pt-4">
            <h3 id="unsaved-drafts-title" className="font-semibold">Unsaved drafts</h3>
            <ul className="mt-2 grid gap-1">
              {draftsWithoutSavedRow.map(([key, { draft }]) => (
                <li key={typeof key === "string" ? key : draft.conflict ? "unverified" : "untitled"}>
                  <Button variant="outline" className="h-auto w-full justify-start whitespace-normal break-all text-left"
                    disabled={busy} onClick={() => open({ key, missing: Boolean(companion) })}>
                    {draft.conflict
                      ? `Open recovery draft for ${draft.conflict.name}`
                      : `Open ${draft.saved?.name ?? (draft.name || "Untitled circuit")}`}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {feedback ? (
          <p
            id={feedback.kind === "error" ? "workspace-error" : "workspace-status"}
            role={feedback.kind === "error" ? "alert" : "status"}
            className={feedback.kind === "error" ? "report-error mt-3 break-words" : "mt-3"}
          >
            {feedback.message}
          </p>
        ) : null}
      </dialog>
    </>
  );
}
