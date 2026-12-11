import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { EditorApp } from "./components/editor-app";
import { createWorkerEngine } from "./engine/worker-engine";
import { createEditorModel } from "./model/editor-model";
import { createHalfAdderDraft } from "./model/half-adder";
import { readConflictingDrafts, type RecoveredDraft } from "./workspace/draft-recovery";
import "./editor.css";

async function mountEditor() {
  const model = createEditorModel(createWorkerEngine());
  const stored = readConflictingDrafts();
  // Keep the tab associated with its original workspace, even if it opens the example first.
  const workspaceId = stored.find(({ base }) => base.workspaceId)?.base.workspaceId;
  const recoveries = workspaceId ? [
    ...stored.filter(({ base }) => base.workspaceId === workspaceId),
    ...stored.filter(({ base }) => !base.workspaceId),
  ] : stored;
  let restored: RecoveredDraft | undefined;
  let initialExample = false;
  let initialNavigationError: string | undefined;
  if (new URLSearchParams(location.search).get("example") === "half-adder") {
    try {
      await model.openDraft(createHalfAdderDraft());
      initialExample = true;
    } catch (error) {
      initialNavigationError = `Could not open the half adder. ${error instanceof Error ? error.message : String(error)}`;
    }
  } else {
    for (const recovery of recoveries) {
      try {
        await model.openDraft(recovery.draft, recovery.context);
        restored = recovery;
        break;
      } catch (error) {
        console.error("Could not restore the browser draft.", error);
      }
    }
  }

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <EditorApp model={model} workspaceId={workspaceId} restored={restored}
        initialExample={initialExample} initialNavigationError={initialNavigationError}
        recoveries={recoveries.filter((recovery) => recovery !== restored)} />
    </StrictMode>,
  );
}

void mountEditor();
