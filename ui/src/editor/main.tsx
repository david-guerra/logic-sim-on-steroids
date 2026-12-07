import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { EditorApp } from "./components/editor-app";
import { createWorkerEngine } from "./engine/worker-engine";
import { createEditorModel } from "./model/editor-model";
import { readConflictingDraft } from "./workspace/draft-recovery";
import "./editor.css";

async function mountEditor() {
  const model = createEditorModel(createWorkerEngine());
  let recovery = readConflictingDraft();
  if (recovery) {
    try {
      await model.openDraft(recovery.draft, recovery.context);
    } catch (error) {
      console.error("Could not restore the browser draft.", error);
      recovery = undefined;
    }
  }

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <EditorApp model={model} recoveredBase={recovery?.base} />
    </StrictMode>,
  );
}

void mountEditor();
