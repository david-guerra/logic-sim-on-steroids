import { useCallback, useEffect, useRef, useState } from "react";
import type { EditorModel } from "../model/editor-model";
import type { Point } from "../model/layout";
import type { RecoveredDraft } from "../workspace/draft-recovery";
import { useWorkspaceNavigation } from "../workspace/use-workspace-navigation";
import { CanvasHint } from "./canvas-hint";
import { CanvasTools, SimulationControls, ZoomControls } from "./canvas-tools";
import { CircuitCanvas } from "./circuit-canvas";
import { ComponentLibrary, type SheetOpener } from "./component-library";
import { ComponentPicker } from "./component-picker";
import { EditorContext, openPickerHere, type EditorView } from "./editor-context";
import { useWideLayout } from "./use-wide-layout";
import { EmptyBoard } from "./empty-board";
import { isTyping } from "./keys";
import { SignalStrip } from "./signal-strip";
import { RenameField } from "./rename-field";
import { SelectionActions } from "./selection-actions";
import { ShortcutsPanel } from "./shortcuts-panel";
import { StatusBar } from "./status-bar";
import { SubcircuitNavigation } from "./subcircuit-navigation";
import { TopBar } from "./top-bar";

/** Keyboard shortcuts and presses outside the canvas that close or dismiss what is open. */
function useEditorShortcuts(view: EditorView, shortcutsOpen: boolean, setShortcutsOpen: (open: boolean) => void) {
  useEffect(() => {
    const { model, viewport } = view;

    function onKeyDown(event: KeyboardEvent) {
      const { key, target } = event;
      if (view.workspace.navigating.current || document.querySelector("dialog[open]")) return;
      // Esc backs out of one thing at a time: the shortcuts, then whatever the model has open.
      if (key === "Escape") {
        if (shortcutsOpen) setShortcutsOpen(false);
        else if (view.workspace.camera.isHand()) view.workspace.camera.setHand(false);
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
      else if (key.toLowerCase() === "f") view.workspace.camera.restore();
      else if (key === "?") setShortcutsOpen(!shortcutsOpen);
      else if (key === "c" || key === "C") void model.stepClock();
      else if (key === "p" || key === "P") model.toggleClockPlayback();
      else if (key === "r" || key === "R") void model.resetSimulation();
      else if (!onCanvas) return;
      else if (key === "o" || key === "O") {
        if (!view.workspace.openSelectedSubcircuit()) return;
      } else if ((key === "t" || key === "T") && selectedId !== undefined) void model.toggleInput(selectedId);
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

export function EditorApp({ model, workspaceId, restored, recoveries, initialExample = false, initialNavigationError }: {
  model: EditorModel;
  workspaceId?: string;
  restored?: RecoveredDraft;
  recoveries: RecoveredDraft[];
  initialExample?: boolean;
  initialNavigationError?: string;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const pointer = useRef<() => Point | undefined>(() => undefined);
  const workspace = useWorkspaceNavigation(model, viewport, workspaceId, restored, recoveries, initialExample, initialNavigationError);
  const view: EditorView = { model, viewport, pointer, workspace };
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /** How the library sheet was opened on a narrow screen, or undefined while it is closed. */
  const [librarySheet, setLibrarySheet] = useState<SheetOpener>();
  /** The button that opened the sheet, which takes focus back when Esc closes it. */
  const libraryTrigger = useRef<Element | null>(null);
  const wide = useWideLayout();
  useEditorShortcuts(view, shortcutsOpen, setShortcutsOpen);
  /** Beside the open library, Add opens the quick picker. On a narrower screen it opens the library as a sheet. */
  function addComponent(opener: SheetOpener) {
    if (wide) return openPickerHere(view);
    libraryTrigger.current = document.activeElement;
    setLibrarySheet(opener);
  }
  const closeLibrary = useCallback((returnFocus: boolean) => {
    setLibrarySheet(undefined);
    if (!returnFocus) return;
    const trigger = libraryTrigger.current;
    const target = trigger instanceof HTMLElement && trigger.checkVisibility()
      ? trigger : document.getElementById("add-component");
    target?.focus();
  }, []);

  return (
    <EditorContext value={view}>
      {workspace.pending && <p role="status" className="absolute top-12 left-4 z-40 rounded-md border bg-background px-3 py-1 shadow-float">
        {workspace.pending}
      </p>}
      <main inert={Boolean(workspace.pending)} className="relative grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr_auto]">
        <div>
          <TopBar shortcutsOpen={shortcutsOpen} onToggleShortcuts={() => setShortcutsOpen(!shortcutsOpen)} />
          <SubcircuitNavigation />
        </div>
        <ShortcutsPanel open={shortcutsOpen} />
        <div className="flex min-h-0">
          <ComponentLibrary sheetOpener={librarySheet} onCloseSheet={closeLibrary} />
          <div className="flex min-w-0 flex-1 flex-col">
            <SignalStrip />
            <div className="grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-[1fr_auto]">
              <CanvasTools libraryOpen={librarySheet !== undefined} onAdd={addComponent}
                onCloseLibrary={() => closeLibrary(false)} />
              <div className="relative col-start-2 row-start-1 min-h-0 [container-type:size] max-sm:col-span-2">
                <div ref={viewport} id="canvas-scroll" className="absolute inset-0 overflow-hidden">
                  <CircuitCanvas />
                </div>
                <ComponentPicker />
                <SelectionActions />
                <RenameField />
                <CanvasHint />
                <EmptyBoard onAdd={addComponent} />
              </div>
              <div className="col-span-2 row-start-2 flex min-h-14 flex-wrap items-center px-3 pb-3 max-sm:col-span-1 max-sm:col-start-2 max-sm:justify-end max-sm:gap-2 max-sm:pl-0">
                <SimulationControls />
                <ZoomControls />
              </div>
            </div>
          </div>
        </div>
        <StatusBar />
      </main>
    </EditorContext>
  );
}
