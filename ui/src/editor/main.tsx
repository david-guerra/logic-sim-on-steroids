import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { EditorApp } from "./components/editor-app";
import { createWorkerEngine } from "./engine/worker-engine";
import { createEditorModel } from "./model/editor-model";
import { readConflictingDrafts, type RecoveredDraft } from "./workspace/draft-recovery";
import "./editor.css";

async function mountEditor() {
  const model = createEditorModel(createWorkerEngine());
  const stored = readConflictingDrafts();
  // Restore a verified draft first so the tab reconnects to its original workspace.
  const workspaceId = stored.find(({ base }) => base.workspaceId)?.base.workspaceId;
  const recoveries = workspaceId ? [
    ...stored.filter(({ base }) => base.workspaceId === workspaceId),
    ...stored.filter(({ base }) => !base.workspaceId),
  ] : stored;
  let restored: RecoveredDraft | undefined;
  for (const recovery of recoveries) {
    try {
      await model.openDraft(recovery.draft, recovery.context);
      restored = recovery;
      break;
    } catch (error) {
      console.error("Could not restore the browser draft.", error);
    }
  }

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <EditorApp model={model} workspaceId={workspaceId} restored={restored}
        recoveries={recoveries.filter((recovery) => recovery !== restored)} />
    </StrictMode>,
  );
}

void mountEditor();
