import { useEffect, useRef } from "react";
import { attachCanvasController } from "../canvas/canvas-controller";
import type { Draft } from "../model/circuit-edits";
import { canvasSize } from "../model/layout";
import { createSvgRenderer } from "../renderer/svg-renderer";
import { useEditorView } from "./editor-context";

/**
 * Hosts the circuit renderer. React renders this element once. The renderer draws every later change straight
 * from the editor model, so pointer moves and simulation steps never re-render React components.
 */
export function CircuitCanvas() {
  const { model, viewport, pointer } = useEditorView();
  const canvas = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const renderer = createSvgRenderer(canvas.current!);
    const controller = attachCanvasController(model, renderer);
    pointer.current = controller.pointer;
    let fittedTo: Draft["positions"] | undefined;
    let focusRequest: number | undefined;

    /** Grows the canvas to fill the viewport and contain every component. */
    function fit() {
      const scroller = viewport.current;
      if (!scroller) return;
      const viewSize = { width: scroller.clientWidth, height: scroller.clientHeight };
      const { draft, definitions } = model.getState();
      model.setBounds(canvasSize(draft, definitions, viewSize));
    }

    function draw() {
      const state = model.getState();
      // A drag keeps the canvas size until it ends, so the dragged component stays under the pointer.
      if (state.interaction.kind !== "moving" && state.draft.positions !== fittedTo) {
        fittedTo = state.draft.positions;
        fit();
      }
      const latest = model.getState();
      renderer.render(latest);
      if (latest.focus && latest.focus.id !== focusRequest) {
        focusRequest = latest.focus.id;
        renderer.focus(latest.focus.target);
      }
    }

    draw();
    const unsubscribe = model.subscribe(draw);
    const resizing = new ResizeObserver(fit);
    if (viewport.current) resizing.observe(viewport.current);
    return () => {
      resizing.disconnect();
      unsubscribe();
      controller.dispose();
      pointer.current = () => undefined;
    };
  }, [model, viewport, pointer]);

  return (
    <svg
      ref={canvas} id="circuit" tabIndex={0} aria-label="Circuit canvas" aria-describedby="status" aria-keyshortcuts="A"
    />
  );
}
