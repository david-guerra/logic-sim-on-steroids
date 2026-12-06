import { useRef, useState } from "react";
import type { SavedCircuitEntry, SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import type { Draft } from "../model/circuit-edits";
import { createCompanionClient } from "../workspace/companion-client";
import { useEditor, useEditorView } from "./editor-context";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

function summary({ name, circuit: { id, revision } }: SavedCircuitEntry): SavedCircuitSummary {
  return { name, id, revision };
}

export function WorkspaceDialog({ buttonClassName }: { buttonClassName: string }) {
  const { model } = useEditorView();
  const hasComponents = useEditor((state) => state.draft.netlist.components.length > 0);
  const dialog = useRef<HTMLDialogElement>(null);
  const savedDraft = useRef<Draft | undefined>(model.getState().draft);
  const [companion, setCompanion] = useState<ReturnType<typeof createCompanionClient>>();
  const [pairingCode, setPairingCode] = useState("");
  const [name, setName] = useState("");
  const [saved, setSaved] = useState<SavedCircuitSummary>();
  const [circuits, setCircuits] = useState<SavedCircuitSummary[]>([]);
  const [openTarget, setOpenTarget] = useState<SavedCircuitSummary>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; message: string }>();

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
    dialog.current?.showModal();
    if (companion) void perform(async () => setCircuits(await companion.list()));
  }

  function connect() {
    void perform(async () => {
      const client = createCompanionClient(pairingCode.trim());
      const available = await client.list();
      if (saved && !available.some(({ id }) => id === saved.id)) {
        setName(saved.name);
        setSaved(undefined);
        savedDraft.current = undefined;
      }
      setCircuits(available);
      setCompanion(client);
      setPairingCode("");
    });
  }

  function save() {
    if (!companion) return;
    void perform(async () => {
      await model.settleRename();
      const draft = model.getState().draft;
      const contents = { netlist: draft.netlist, positions: Object.fromEntries(draft.positions) };
      const entry = saved ? await companion.update(saved, contents) : await companion.create(name, contents);
      const current = summary(entry);
      savedDraft.current = draft;
      setSaved(current);
      setOpenTarget(undefined);
      setCircuits((list) => [...list.filter(({ id }) => id !== current.id), current]
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)));
      setFeedback({ kind: "success", message: `Saved ${current.name}.` });
    });
  }

  function open(target: SavedCircuitSummary) {
    if (!companion) return;
    void perform(async () => {
      const entry = await companion.open(target.id);
      const { netlist, positions } = entry.circuit;
      await model.openDraft({ netlist, positions: new Map(Object.entries(positions)) });
      savedDraft.current = model.getState().draft;
      setSaved(summary(entry));
      dialog.current?.close();
    });
  }

  function choose(target: SavedCircuitSummary) {
    if (model.getState().draft !== savedDraft.current) setOpenTarget(target);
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
        {companion ? (
          <>
            <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); save(); }}>
              {saved ? (
                <p className="break-all font-medium" title={saved.id}>{saved.name}</p>
              ) : (
                <>
                  <label htmlFor="circuit-name">Circuit name</label>
                  <Input id="circuit-name" placeholder="half-adder" maxLength={80} value={name} disabled={busy}
                    onChange={(event) => setName(event.target.value)} />
                </>
              )}
              <Button id="workspace-save" className="justify-self-start" disabled={busy || !hasComponents || (!saved && !name.trim())}>
                {saved ? "Save changes" : "Save circuit"}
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
              {openTarget ? (
                <div className="mt-3 rounded-md border p-3">
                  <p className="mb-2">Opening {openTarget.name} discards the unsaved changes in this draft.</p>
                  <Button size="sm" disabled={busy} onClick={() => open(openTarget)}>Discard and open</Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpenTarget(undefined)}>Keep editing</Button>
                </div>
              ) : null}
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
