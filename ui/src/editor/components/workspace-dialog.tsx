import { useEffect, useRef, useState } from "react";
import type { SavedCircuitEntry, SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import type { Draft } from "../model/circuit-edits";
import { connectCompanion, SaveConflict } from "../workspace/companion-client";
import { clearConflictingDraft, storeConflictingDraft } from "../workspace/draft-recovery";
import { type CompanionClient, useEditor, useEditorView } from "./editor-context";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

function summary({ name, circuit: { id, revision } }: SavedCircuitEntry): SavedCircuitSummary {
  return { name, id, revision };
}

export function WorkspaceDialog({ buttonClassName }: { buttonClassName: string }) {
  const { model, recoveredBase, workspace: { companion, setCompanion, saved, setSaved } } = useEditorView();
  const hasComponents = useEditor((state) => state.draft.netlist.components.length > 0);
  const dialog = useRef<HTMLDialogElement>(null);
  const savedDraft = useRef<Draft | undefined>(model.getState().draft);
  const workspaceId = useRef(recoveredBase?.workspaceId);
  const [pairingCode, setPairingCode] = useState("");
  const [name, setName] = useState("");
  const [conflict, setConflict] = useState(recoveredBase);
  const [recoveryStored, setRecoveryStored] = useState(Boolean(recoveredBase));
  const [circuits, setCircuits] = useState<SavedCircuitSummary[]>([]);
  const [openTarget, setOpenTarget] = useState<SavedCircuitSummary>();
  const [switchTarget, setSwitchTarget] = useState<CompanionClient>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string }>();
  const updating = conflict ? undefined : saved;
  const latest = conflict?.workspaceId && conflict.workspaceId === companion?.workspaceId
    ? circuits.find(({ id }) => id === conflict.id) : undefined;

  function hasUnsavedChanges() {
    return Boolean(conflict) || model.getState().draft !== savedDraft.current;
  }

  useEffect(() => {
    if (!conflict) return;
    let { draft, definitions } = model.getState();
    return model.subscribe(() => {
      const state = model.getState();
      if (state.draft === draft && state.definitions === definitions) return;
      ({ draft, definitions } = state);
      setRecoveryStored(storeConflictingDraft(conflict, state));
    });
  }, [conflict, model]);

  function finishRecovery() {
    if (!conflict) return;
    clearConflictingDraft();
    setConflict(undefined);
    setName("");
  }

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
    setOpenTarget(undefined);
    setSwitchTarget(undefined);
    dialog.current?.showModal();
    if (companion) void perform(async () => setCircuits(await companion.list()));
  }

  async function activateWorkspace(client: CompanionClient, switchingWorkspaces: boolean) {
    const available = await client.list();
    if (switchingWorkspaces) {
      await model.openDraft({ netlist: { components: [], wires: [] }, positions: new Map() });
      savedDraft.current = model.getState().draft;
      setSaved(undefined);
      finishRecovery();
      setName("");
    } else if (updating && !available.some(({ id }) => id === updating.id)) {
      setName(updating.name);
      setSaved(undefined);
      savedDraft.current = undefined;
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
        if (hasUnsavedChanges()) {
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
        setRecoveryStored(storeConflictingDraft(updating, state));
        setConflict(updating);
        setName("");
        setOpenTarget(undefined);
        return;
      }
      const current = summary(entry);
      savedDraft.current = draft;
      setSaved({ ...current, workspaceId: companion.workspaceId });
      finishRecovery();
      setOpenTarget(undefined);
      setCircuits((list) => [...list.filter(({ id }) => id !== current.id), current]
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)));
      setFeedback({ kind: "success", message: `Saved ${current.name}.` });
    });
  }

  function open(target: SavedCircuitSummary) {
    if (!companion) return;
    void perform(async () => {
      const entry = await companion.openResolved(target.id);
      const { id, netlist, positions } = entry.circuit;
      await model.openDraft({ netlist, positions: new Map(Object.entries(positions)) }, { definitions: entry.definitions, rootId: id });
      savedDraft.current = model.getState().draft;
      setSaved({ ...summary(entry), workspaceId: companion.workspaceId });
      finishRecovery();
      dialog.current?.close();
    });
  }

  function choose(target: SavedCircuitSummary) {
    if (hasUnsavedChanges()) setOpenTarget(target);
    else open(target);
  }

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
            <p id={feedback?.kind === "error" ? undefined : "workspace-error"} role="status" className="break-words">
              Save conflict. {conflict.name} changed in the workspace. {recoveryStored
                ? "Your draft stays in this tab when you reload."
                : "Keep this tab open to retain your current draft."}
            </p>
            {latest ? (
              <Button variant="outline" size="sm" className="justify-self-start" disabled={busy} onClick={() => choose(latest)}>
                Open latest saved revision
              </Button>
            ) : null}
          </div>
        ) : null}
        {companion ? (
          <>
            {openTarget ? (
              <div className="mb-3 rounded-md border p-3">
                <p className="mb-2">Opening {openTarget.name} discards the unsaved changes in this draft.</p>
                <Button size="sm" disabled={busy} onClick={() => open(openTarget)}>Discard and open</Button>
                <Button size="sm" variant="ghost" disabled={busy} autoFocus onClick={() => setOpenTarget(undefined)}>Keep editing</Button>
              </div>
            ) : null}
            <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); save(); }}>
              {updating ? (
                <p className="break-all font-medium" title={updating.id}>{updating.name}</p>
              ) : (
                <>
                  <label htmlFor="circuit-name">Circuit name</label>
                  <Input id="circuit-name" placeholder="half-adder" maxLength={80} value={name} disabled={busy}
                    onChange={(event) => setName(event.target.value)} />
                </>
              )}
              <Button id="workspace-save" className="justify-self-start" disabled={busy || !hasComponents || (!updating && !name.trim())}>
                {updating ? "Save changes" : conflict ? "Save draft as new circuit" : "Save circuit"}
              </Button>
            </form>
            <section aria-labelledby="saved-circuits-title" className="mt-4 border-t pt-4">
              <h3 id="saved-circuits-title" className="font-semibold">Saved circuits</h3>
              {circuits.length === 0 ? <p className="mt-2 text-muted-foreground">No saved circuits yet.</p> : (
                <ul className="mt-2 grid gap-1">
                  {circuits.map((row) => (
                    <li key={row.id}>
                      <Button
                        variant="outline" className="h-auto w-full justify-start whitespace-normal break-all text-left"
                        data-circuit-id={row.id} disabled={busy} onClick={() => choose(row)}
                      >
                        Open {row.name}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <Button id="workspace-disconnect" className="mt-3" variant="ghost" size="sm" disabled={busy} onClick={() => {
              setCompanion(undefined);
              setCircuits([]);
              setOpenTarget(undefined);
              setFeedback(undefined);
            }}>
              Disconnect
            </Button>
          </>
        ) : switchTarget ? (
          <div className="grid gap-2">
            <p>This companion serves a different circuit workspace. Switching discards your unsaved draft.</p>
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
              <a href="./index.html" className="underline underline-offset-2">Set up the local companion</a> and paste its
              pairing code. Allow Firefox to access device apps and services if prompted.
            </p>
            <label htmlFor="pairing-code">Pairing code</label>
            <Input id="pairing-code" type="password" autoComplete="off" disabled={busy} value={pairingCode}
              onChange={(event) => setPairingCode(event.target.value)} />
            <Button id="workspace-connect" className="justify-self-start" disabled={busy || !pairingCode.trim()}>
              {busy ? "Connecting…" : "Connect"}
            </Button>
          </form>
        )}
        {feedback ? (
          <p
            id={feedback.kind === "error" ? "workspace-error" : "workspace-status"}
            role={feedback.kind === "error" ? "alert" : "status"} className="mt-3"
          >
            {feedback.message}
          </p>
        ) : null}
      </dialog>
    </>
  );
}
