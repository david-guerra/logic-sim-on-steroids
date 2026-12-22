import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { SavedCircuitEntry, SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import { connectCompanion, PairingRefused, SaveConflict, type CompanionClient } from "../workspace/companion-client";
import {
  detachSavedCircuit, draftName, draftsWithoutRow, hasSavedRevision, rowKey, summary, type DraftKey, type DraftTarget,
} from "../workspace/use-workspace-navigation";
import { useEditor, useEditorView } from "./editor-context";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export function WorkspaceDialog({ children }: { children(actions: {
  show(): void; save(): void; copy(): void; newCircuit(): void; discard(): void; busy: boolean;
}): ReactNode }) {
  const { model, workspace } = useEditorView();
  const { companion, setCompanion, workspaceId, active, setActive, inactiveDrafts } = workspace;
  const { saved, name, conflict } = active;
  const hasComponents = useEditor((state) => state.draft.netlist.components.length > 0);
  const activeIsDirty = useSyncExternalStore(model.subscribe, workspace.isActiveDirty);
  const hasUnsavedChanges = activeIsDirty || inactiveDrafts.size > 0;
  const dialog = useRef<HTMLDialogElement>(null);
  const newDialog = useRef<HTMLDialogElement>(null);
  const discardDialog = useRef<HTMLDialogElement>(null);
  /** The draft the discard question is about, and whether its saved circuit is still there. */
  const [discarding, setDiscarding] = useState<{ key: DraftKey; saved: boolean }>();
  const nameField = useRef<HTMLInputElement>(null);
  const pairingField = useRef<HTMLInputElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  /** Whether Save opened the dialog, so it asks for the name at once and closes when the save succeeds. */
  const [openedToSave, setOpenedToSave] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copyName, setCopyName] = useState("");
  const [pairingCode, setPairingCode] = useState("");
  const [circuits, setCircuits] = useState<SavedCircuitSummary[]>([]);
  const [openingLatest, setOpeningLatest] = useState(false);
  const [switchTarget, setSwitchTarget] = useState<CompanionClient>();
  const [busy, setBusy] = useState(false);
  const performing = useRef(false);
  /** The outcome to show. `pairing` marks a refused code, which the dialog asks for again. */
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string; pairing?: boolean }>();
  /** Set by a finished save until focus is back in the drawing. */
  const saveFinished = useRef(false);
  useEffect(() => {
    if (feedback?.kind !== "success") return;
    const timeout = window.setTimeout(() => setFeedback(undefined), 6000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);
  const updating = conflict || copying ? undefined : saved;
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

  async function perform(action: () => Promise<void>, pending?: string) {
    if (performing.current) return;
    performing.current = true;
    if (pending) {
      workspace.navigating.current = true;
      workspace.setPending(pending);
    }
    setBusy(true);
    setFeedback(undefined);
    try {
      await action();
    } catch (error) {
      const pairing = error instanceof PairingRefused;
      if (pairing && !dialog.current?.open) dialog.current?.showModal();
      setFeedback({ kind: "error", message: error instanceof Error ? error.message : String(error), pairing });
    } finally {
      performing.current = false;
      if (pending) {
        workspace.navigating.current = false;
        workspace.setPending(undefined);
      }
      setBusy(false);
    }
  }

  // Focus goes to what the save needs next: the pairing code, then a name, then Save itself.
  useLayoutEffect(() => {
    if (workspace.pending || !(openedToSave || feedback?.pairing)) return;
    (pairingField.current ?? nameField.current ?? saveButton.current)?.focus();
  }, [openedToSave, workspace.pending, busy, companion, feedback]);

  // The Save button that had focus goes away once the circuit is saved.
  useLayoutEffect(() => {
    if (busy || !saveFinished.current) return;
    saveFinished.current = false;
    if (document.activeElement === document.body || document.activeElement?.closest("header")) model.focusSelection();
  });

  function show({ toSave = false, copy = false, load = true } = {}) {
    setOpenedToSave(toSave);
    setCopying(copy);
    setCopyName("");
    setFeedback(undefined);
    setOpeningLatest(false);
    setSwitchTarget(undefined);
    dialog.current?.showModal();
    if (companion && load) void perform(async () => setCircuits(await companion.list()));
  }

  useLayoutEffect(() => {
    workspace.workspaceDialog.current = () => show();
    return () => { workspace.workspaceDialog.current = () => undefined; };
  });

  async function activateWorkspace(client: CompanionClient, switchingWorkspaces: boolean) {
    const available = await client.list();
    if (switchingWorkspaces) {
      await workspace.resetWorkspace();
    } else if (saved && !conflict && !available.some(({ id }) => id === saved.id)) {
      setActive(detachSavedCircuit);
    }
    workspace.joinWorkspace(client.workspaceId);
    setCircuits(available);
    setCompanion(client);
    setPairingCode("");
    setSwitchTarget(undefined);
    // A draft that came back after a reload brought its definitions along, which may have changed since.
    if (!switchingWorkspaces && (!conflict || conflict.workspaceId === client.workspaceId)) {
      await model.refreshSubcircuits(client.resolveSubcircuits, (conflict ?? saved)?.id);
    }
  }

  /** Goes back to asking for a pairing code. The drafts stay tied to their workspace. */
  function disconnect() {
    setCompanion(undefined);
    setCircuits([]);
    setOpeningLatest(false);
  }

  function connect() {
    void perform(async () => {
      const client = await connectCompanion(pairingCode.trim(), disconnect);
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

  function requestSave() {
    if (busy) return;
    if (companion && saved && !conflict) save(false, true);
    else show({ toSave: true });
  }

  function requestNew() {
    if (busy) return;
    void perform(async () => {
      await model.settleRename();
      if (workspace.hasDirtyUntitled()) newDialog.current?.showModal();
      else await workspace.startNewDraft();
    }, "Opening new circuit…");
  }

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      if (!document.querySelector("dialog[open]") && !workspace.navigating.current && !event.repeat) requestSave();
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  });

  function save(copy = copying, closeAfter = false) {
    if (!companion || busy) return;
    void perform(async () => {
      await model.settleRename();
      const { draft } = model.getState();
      const { netlist } = draft;
      const contents = { netlist, positions: Object.fromEntries(draft.positions) };
      const target = copy ? undefined : conflict ? undefined : saved;
      const chosenName = (copy ? copyName : name).trim();
      if (!target && !chosenName) throw new Error("Enter a circuit name.");
      if (copy && (chosenName === draftName(active).trim()
        || (await companion.list()).some((circuit) => circuit.name === chosenName))) {
        throw new Error("Choose a distinct name for the copy.");
      }
      let entry: SavedCircuitEntry;
      try {
        entry = target ? await companion.update(target, contents) : await companion.create(chosenName, contents);
      } catch (error) {
        if (closeAfter && error instanceof PairingRefused) setOpenedToSave(true);
        if (!(error instanceof SaveConflict) || !target) throw error;
        setActive({ ...active, conflict: target, name: "" });
        setOpeningLatest(false);
        setCopying(false);
        if (closeAfter) setOpenedToSave(true);
        dialog.current?.showModal();
        setCircuits(await companion.list());
        return;
      }
      const current = summary(entry);
      if (copy) await workspace.activateCopy(entry, companion);
      else workspace.finishSave({
        circuitId: current.id, baseline: draft, saved: { ...current, workspaceId: companion.workspaceId },
        name: "", placements: target ? active.placements : undefined, exampleNetlist: active.exampleNetlist,
      });
      setOpeningLatest(false);
      setCircuits((list) => [...list.filter(({ id }) => id !== current.id), current]
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)));
      setFeedback({ kind: "success", message: `Saved ${current.name}.` });
      if (closeAfter || openedToSave) {
        dialog.current?.close();
        saveFinished.current = true;
      }
      workspace.savedCircuitsChanged();
    }, closeAfter ? "Saving circuit…" : undefined);
  }

  function open(target: DraftTarget) {
    void perform(async () => {
      await workspace.openFromCircuits(companion, target);
      dialog.current?.close();
    });
  }

  function askToDiscard(key: DraftKey) {
    if (key === workspace.activeKey && hasSavedRevision(active) && !companion) {
      show();
      setFeedback({ kind: "error", message: "Going back to the last saved revision needs the circuit workspace. "
        + "Connect it, then discard your changes. Your draft is kept." });
      return;
    }
    void perform(async () => {
      const draft = key === workspace.activeKey ? active : inactiveDrafts.get(key)?.draft;
      let saved = draft !== undefined && hasSavedRevision(draft);
      if (saved && companion) {
        // Only a list loaded now shows that the saved circuit was deleted. The open draft goes back to it, so it needs one.
        const available = await companion.list().catch((error: unknown) => {
          if (key === workspace.activeKey) throw error;
        });
        if (available) {
          setCircuits(available);
          saved = available.some(({ id }) => id === key);
        }
      }
      setDiscarding({ key, saved });
      discardDialog.current?.showModal();
    });
  }

  function discard() {
    discardDialog.current?.close();
    if (!discarding) return;
    const { key, saved } = discarding;
    const open = key === workspace.activeKey;
    void perform(async () => {
      await workspace.discardDraft(companion, key, saved);
      if (open) dialog.current?.close();
    }, open ? "Discarding draft…" : undefined);
  }

  const discardButton = (key: DraftKey, name: string) => (
    <Button variant="ghost" size="sm" disabled={busy} title={`Discard the draft of ${name}`} onClick={() => askToDiscard(key)}>
      Discard
    </Button>
  );
  /** Shown in the dialog beside the field it is about. */
  const report = feedback && (
    <p id={feedback.kind === "error" ? "workspace-error" : "workspace-status"} role={feedback.kind === "error" ? "alert" : "status"}
      className={feedback.kind === "error" ? "report-error break-words" : "break-words"}>
      {feedback.message}
    </p>
  );
  const listedDrafts = draftsWithoutRow(inactiveDrafts, circuits);
  const discardingOpen = discarding?.key === workspace.activeKey;
  const discardingDraft = discardingOpen ? active : inactiveDrafts.get(discarding?.key)?.draft;

  return (
    <>
      {children({ show: () => show(), save: requestSave, copy: () => show({ toSave: true, copy: true }), newCircuit: requestNew,
        discard: () => askToDiscard(workspace.activeKey), busy })}
      <dialog ref={newDialog} id="new-circuit-dialog" aria-labelledby="new-circuit-title"
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border bg-background p-5 text-foreground shadow-float backdrop:bg-black/40">
        <h2 id="new-circuit-title" className="font-semibold">Keep your untitled draft?</h2>
        <p className="my-3">There is already an untitled draft with unsaved changes. New circuit replaces only that draft.</p>
        <div className="flex flex-wrap gap-2 [&_button]:min-h-11">
          <Button autoFocus variant="outline" onClick={() => newDialog.current?.close()}>Keep draft</Button>
          <Button onClick={() => {
            newDialog.current?.close();
            void perform(async () => {
              if (active.circuitId || active.conflict) await workspace.openFromCircuits(companion, { key: undefined });
              show({ toSave: true, load: false });
              if (companion) setCircuits(await companion.list());
            }, "Opening untitled draft…");
          }}>Save untitled draft</Button>
          <Button variant="outline" onClick={() => {
            newDialog.current?.close();
            void perform(async () => { await workspace.startNewDraft(true); }, "Opening new circuit…");
          }}>Discard untitled and create new</Button>
        </div>
      </dialog>
      <dialog ref={discardDialog} id="discard-dialog" aria-labelledby="discard-title"
        className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border bg-background p-5 text-foreground shadow-float backdrop:bg-black/40">
        <h2 id="discard-title" className="font-semibold [overflow-wrap:anywhere]">
          Discard your changes to {discardingDraft && draftName(discardingDraft)}?
        </h2>
        <p className="my-3">
          {discarding?.saved
            ? discardingOpen ? "The circuit goes back to its last saved revision." : "The saved circuit stays as it is."
            : `This draft has no saved revision to go back to${!discardingOpen ? ""
              : inactiveDrafts.has(undefined) ? ", so your untitled draft opens" : ", so a blank circuit opens"}.`}
          {" "}You can’t undo this. Your other drafts are kept.
        </p>
        <div className="flex flex-wrap gap-2 [&_button]:min-h-11">
          <Button autoFocus onClick={() => discardDialog.current?.close()}>Keep draft</Button>
          <Button variant="outline" onClick={discard}>Discard draft</Button>
        </div>
      </dialog>
      {/* A problem stays below the header until it is dismissed. A success passes over the canvas. Neither blocks a control. */}
      {feedback?.kind === "error" && !dialog.current?.open && (
        <div className="flex min-h-9 items-center gap-3 border-b bg-chrome px-4 py-1 text-xs">
          <p role="alert" className="report-error min-w-0 flex-1 [overflow-wrap:anywhere]">{feedback.message}</p>
          <Button variant="ghost" size="sm" className="shrink-0 max-sm:h-11" aria-label="Dismiss save message" onClick={() => setFeedback(undefined)}>×</Button>
        </div>
      )}
      {feedback?.kind === "success" && !dialog.current?.open && (
        <p role="status" className="pointer-events-none absolute top-[62px] left-1/2 z-40 w-max max-w-[min(24rem,calc(100%-2rem))] -translate-x-1/2 truncate rounded-md border bg-background px-3 py-2 text-xs shadow-float">
          {feedback.message}
        </p>
      )}
      <dialog
        id="workspace-dialog" ref={dialog} aria-labelledby="workspace-title"
        onClick={(event) => { if (event.target === event.currentTarget && !busy) event.currentTarget.close(); }}
        onCancel={(event) => { if (busy) event.preventDefault(); }}
        onClose={() => {
          setOpenedToSave(false);
          // A problem the dialog showed was read there. A success may still show below the canvas.
          setFeedback((current) => current?.kind === "error" ? undefined : current);
        }}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-lg border bg-background p-5 text-foreground shadow-float backdrop:bg-black/40 [&_button]:max-sm:min-h-11"
      >
        <div className="mb-4 flex items-center justify-between gap-4">
          <h2 id="workspace-title" className="text-sm font-semibold">{copying ? "Save a copy" : "Circuit workspace"}</h2>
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
                : `The original workspace for ${conflict.name} could not be verified.`} {active.stored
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
                  <Input ref={nameField} id="circuit-name" placeholder="half-adder" maxLength={80} value={copying ? copyName : name}
                    onChange={(event) => {
                      const name = event.target.value;
                      if (copying) setCopyName(name);
                      else setActive((current) => ({ ...current, name }));
                    }} />
                </>
              )}
              {report}
              <p id="workspace-draft-status" className="text-xs text-muted-foreground" role="status">
                {activeIsDirty ? "Unsaved changes" : updating ? "Saved" : "Not saved"}
              </p>
              <Button ref={saveButton} id="workspace-save" className="justify-self-start" disabled={busy || !hasComponents || (!updating && !(copying ? copyName : name).trim())}>
                {copying ? "Save a copy" : updating ? "Save changes" : conflict ? "Save draft as new circuit" : "Save circuit"}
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
                          variant="outline" className="h-auto w-full shrink justify-start whitespace-normal break-all text-left"
                          data-circuit-id={id} disabled={busy} onClick={() => open({ key: id })}
                          aria-describedby={dirty ? `draft-${id}` : undefined}
                        >
                          Open {name}
                        </Button>
                        {dirty && <>
                          <span id={`draft-${id}`} className="shrink-0 text-xs text-muted-foreground">
                            {draftConflict ? "Save conflict" : "Unsaved changes"}
                          </span>
                          {discardButton(id, name)}
                        </>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            <Button id="workspace-disconnect" className="mt-3" variant="ghost" size="sm" disabled={busy} onClick={() => {
              disconnect();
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
            {report}
          </div>
        ) : (
          <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); connect(); }}>
            <p className="text-muted-foreground">
              <a href="./index.html#save-circuits" target="_blank" rel="noopener" className="underline underline-offset-2">
                Save circuits to a folder (opens in a new tab)
              </a>. Paste the pairing code from your terminal. Allow Firefox to access device apps and services if prompted.
            </p>
            <label htmlFor="pairing-code">Pairing code</label>
            <Input ref={pairingField} id="pairing-code" type="password" autoComplete="off" disabled={busy} value={pairingCode}
              onChange={(event) => setPairingCode(event.target.value)} />
            {report}
            <Button id="workspace-connect" className="justify-self-start" disabled={busy || !pairingCode.trim()}>
              {busy ? "Connecting…" : "Connect"}
            </Button>
          </form>
        )}
        {listedDrafts.length > 0 && !switchTarget && (
          <section aria-labelledby="unsaved-drafts-title" className="mt-4 border-t pt-4">
            <h3 id="unsaved-drafts-title" className="font-semibold">Unsaved drafts</h3>
            <ul className="mt-2 grid gap-1">
              {listedDrafts.map(([key, { draft }]) => (
                <li key={rowKey(key)} className="flex items-center gap-2">
                  <Button variant="outline" className="h-auto w-full shrink justify-start whitespace-normal break-all text-left"
                    disabled={busy} onClick={() => open({ key, unlisted: true })}>
                    {`${draft.conflict ? "Open recovery draft for" : "Open"} ${draftName(draft)}`}
                  </Button>
                  {discardButton(key, draftName(draft))}
                </li>
              ))}
            </ul>
          </section>
        )}
      </dialog>
    </>
  );
}
