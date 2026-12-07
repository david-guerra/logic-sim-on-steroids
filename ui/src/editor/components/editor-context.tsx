import { createContext, useContext, useRef, useSyncExternalStore, type RefObject } from "react";
import type { SavedCircuitSummary } from "../../../../server/src/companion-protocol";
import type { EditorModel, EditorState } from "../model/editor-model";
import type { Point } from "../model/layout";
import type { createCompanionClient } from "../workspace/companion-client";

export type CompanionClient = ReturnType<typeof createCompanionClient>;

export interface WorkspaceConnection {
  companion: CompanionClient | undefined;
  setCompanion: (client: CompanionClient | undefined) => void;
  saved: SavedCircuitSummary | undefined;
  setSaved: (saved: SavedCircuitSummary | undefined) => void;
}

/** The editor model and the parts of the page that panels need to reach. */
export interface EditorView {
  model: EditorModel;
  recoveredBase?: SavedCircuitSummary;
  workspace: WorkspaceConnection;
  /** The scrolling element around the canvas. */
  viewport: RefObject<HTMLDivElement | null>;
  /** Reports the pointer's last position over the canvas. The canvas sets it once it mounts. */
  pointer: RefObject<() => Point | undefined>;
}

export const EditorContext = createContext<EditorView | null>(null);

export function useEditorView() {
  const view = useContext(EditorContext);
  if (!view) throw new Error("useEditorView must be used inside an EditorContext provider");
  return view;
}

/**
 * Reads part of the editor state. The component re-renders only when the selected value changes, so a panel that
 * selects a primitive or a stable reference stays still while the pointer moves.
 */
export function useEditor<T>(select: (state: EditorState) => T): T {
  const { model } = useEditorView();
  const cache = useRef<{ state: EditorState; value: T } | null>(null);
  const snapshot = () => {
    const state = model.getState();
    if (cache.current?.state !== state) cache.current = { state, value: select(state) };
    return cache.current.value;
  };
  return useSyncExternalStore(model.subscribe, snapshot);
}

/** Opens the component picker without a double-click: at the pointer, beside the selection, or mid-view. */
export function openPickerHere({ model, viewport, pointer }: EditorView) {
  const element = viewport.current;
  const viewCenter = element
    ? { x: element.scrollLeft + element.clientWidth / 2, y: element.scrollTop + element.clientHeight / 2 }
    : { x: 480, y: 240 };
  model.openPickerNear({ pointer: pointer.current(), viewCenter });
}
