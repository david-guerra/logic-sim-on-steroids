import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { useEditor, useEditorView } from "./editor-context";
import { useOverlayPosition } from "./use-overlay-position";

/** How long feedback stays beside the interaction that caused it. */
const NOTICE_MS = 6000;

/** Feedback beside the interaction that caused it, such as why a wire was rejected. */
export function CanvasHint() {
  const { model } = useEditorView();
  const notice = useEditor((state) => state.notice);
  const hint = useRef<HTMLParagraphElement>(null);

  useOverlayPosition(hint, notice && (({ width }, project) => {
    const { x, y } = project(notice.at);
    return { x: x - width / 2, y: y + 16 };
  }));
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => model.dismissNotice(notice.id), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [model, notice]);

  return (
    <p
      ref={hint} id="canvas-hint" role="status" hidden={!notice} data-tone={notice?.tone}
      className={cn(
        "pointer-events-none absolute z-10 m-0 max-w-[280px] rounded-md border border-l-[3px] border-primary",
        "bg-background px-2.5 py-1.5 text-xs shadow-float",
        notice?.tone === "info" && "border-l border-border-strong text-muted-foreground",
      )}
    >
      {notice?.message}
    </p>
  );
}
