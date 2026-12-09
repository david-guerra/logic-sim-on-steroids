import { useEffect, useMemo, useRef, useState } from "react";
import type { EditorModel } from "../model/editor-model";
import type { Point } from "../model/layout";
import type { SavedCircuitBase } from "../workspace/companion-client";
import type { RecoveryBase } from "../workspace/draft-recovery";
import { CanvasHint } from "./canvas-hint";
import { CircuitCanvas } from "./circuit-canvas";
import { ComponentPicker } from "./component-picker";
import { EditorContext, openPickerHere, type CompanionClient, type EditorView } from "./editor-context";
import { EmptyBoard } from "./empty-board";
import { isTyping } from "./keys";
import { OutputsPanel } from "./outputs-panel";
import { RenameField } from "./rename-field";
import { SelectionActions } from "./selection-actions";
import { ShortcutsPanel } from "./shortcuts-panel";
import { StatusBar } from "./status-bar";
import { TopBar } from "./top-bar";

/** Keyboard shortcuts and presses outside the canvas that close or dismiss what is open. */
function useEditorShortcuts(view: EditorView, shortcutsOpen: boolean, setShortcutsOpen: (open: boolean) => void) {
  useEffect(() => {
    const { model, viewport } = view;

    function onKeyDown(event: KeyboardEvent) {
      const { key, target } = event;
      if (document.querySelector("dialog[open]")) return;
      // Esc backs out of one thing at a time: the shortcuts, then whatever the model has open.
      if (key === "Escape") {
        if (shortcutsOpen) setShortcutsOpen(false);
        else model.backOut();
        return;
      }
      if (event.defaultPrevented || isTyping(target)) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "Z")) {
        event.preventDefault();
        void (event.shiftKey ? model.redo() : model.undo());
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || target instanceof HTMLSelectElement) return;
      // Editing keys act on the circuit only while focus is on the canvas, or nowhere in particular.
      const onCanvas = target === document.body || viewport.current?.contains(target as Node) === true;
      const { selection } = model.getState();
      const selectedId = selection?.kind === "component" ? selection.id : undefined;
      if (key === "a" || key === "A") openPickerHere(view);
      else if (key === "?") setShortcutsOpen(!shortcutsOpen);
      else if (key === "c" || key === "C") void model.stepClock();
      else if (key === "r" || key === "R") void model.resetSimulation();
      else if (!onCanvas) return;
      else if ((key === "t" || key === "T") && selectedId !== undefined) void model.toggleInput(selectedId);
      else if (key === "F2" && selectedId !== undefined) model.startRename(selectedId);
      else if ((key === "Delete" || key === "Backspace") && selection) void model.removeSelection();
      else return;
      event.preventDefault();
    }

    // Feedback belongs to the interaction that caused it. Capturing clears it before a new press can show its own.
    function dismissNotice() {
      const { notice } = model.getState();
      if (notice) model.dismissNotice(notice.id);
    }

    function closeOutside(event: PointerEvent) {
      const target = event.target as Element;
      if (!target.closest?.("#component-picker")) model.closePicker();
      if (shortcutsOpen && !target.closest?.("#shortcuts, #shortcuts-toggle")) setShortcutsOpen(false);
    }

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", dismissNotice, true);
    document.addEventListener("pointerdown", closeOutside);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", dismissNotice, true);
      document.removeEventListener("pointerdown", closeOutside);
    };
  }, [view, shortcutsOpen, setShortcutsOpen]);
}

export function EditorApp({ model, recoveredBase }: { model: EditorModel; recoveredBase?: RecoveryBase }) {
  const viewport = useRef<HTMLDivElement>(null);
  const pointer = useRef<() => Point | undefined>(() => undefined);
  const [companion, setCompanion] = useState<CompanionClient>();
  const [saved, setSaved] = useState<SavedCircuitBase>();
  const view = useMemo<EditorView>(() => ({
    model, recoveredBase, viewport, pointer, workspace: { companion, setCompanion, saved, setSaved },
  }), [model, recoveredBase, companion, saved]);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  useEditorShortcuts(view, shortcutsOpen, setShortcutsOpen);

  return (
    <EditorContext value={view}>
      <main className="relative grid h-dvh grid-rows-[auto_1fr_auto]">
        <div>
          <TopBar shortcutsOpen={shortcutsOpen} onToggleShortcuts={() => setShortcutsOpen(!shortcutsOpen)} />
          <OutputsPanel />
        </div>
        <ShortcutsPanel open={shortcutsOpen} />
        <div ref={viewport} id="canvas-scroll" className="relative overflow-auto bg-background">
          <div id="canvas-surface" className="canvas-surface relative min-h-full w-max min-w-full">
            <CircuitCanvas />
            <EmptyBoard />
            <ComponentPicker />
            <SelectionActions />
            <RenameField />
            <CanvasHint />
          </div>
        </div>
        <StatusBar />
      </main>
    </EditorContext>
  );
}
