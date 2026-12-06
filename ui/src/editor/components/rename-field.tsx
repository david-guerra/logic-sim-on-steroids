import { useLayoutEffect, useRef } from "react";
import { Input } from "@/components/ui/input";
import { BODY_CENTER, HANDLE_TOP } from "../model/layout";
import { useEditor, useEditorView } from "./editor-context";
import { useOverlayPosition } from "./use-overlay-position";

/** Edits a component's ID on the canvas, over the component's label. */
export function RenameField() {
  const { model } = useEditorView();
  const renaming = useEditor((state) => (state.interaction.kind === "renaming" ? state.interaction : undefined));
  const bounds = useEditor((state) => state.bounds);
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useOverlayPosition(form, renaming && (({ width }) => ({
    left: renaming.origin.x + BODY_CENTER.x - width / 2,
    top: renaming.origin.y + HANDLE_TOP - 3,
  })), bounds);
  // Opening the field, or a rejected ID, selects the text so typing replaces it.
  useLayoutEffect(() => {
    if (!renaming) return;
    input.current?.focus();
    input.current?.select();
  }, [renaming?.id, renaming?.origin, renaming?.rejections]);

  return (
    <form
      ref={form} id="rename" hidden={!renaming} className="absolute z-10"
      onSubmit={(event) => {
        event.preventDefault();
        void model.commitRename();
      }}
    >
      <Input
        ref={input} id="component-id" type="text" aria-label="Component ID" spellCheck={false} autoComplete="off"
        value={renaming?.text ?? ""}
        onChange={(event) => model.editName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          model.cancelRename();
        }}
        onBlur={() => void model.settleRename()}
        className="h-auto w-[124px] rounded-[5px] border-primary bg-background px-1.5 py-[3px] text-center font-mono text-xs
          leading-[1.4] font-semibold shadow-[0_0_0_3px_var(--hover)] focus-visible:ring-0 focus-visible:outline-none
          md:text-xs"
      />
    </form>
  );
}
