import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import type { EditorKind } from "../model/circuit-edits";
import { useEditor, useEditorView } from "./editor-context";
import { useOverlayPosition } from "./use-overlay-position";

const choices: { kind: EditorKind; label: string; key: string; icon: ReactNode }[] = [
  {
    kind: "INPUT", label: "Input", key: "I",
    icon: <><rect x="1.5" y="2" width="12" height="10" rx="2" /><path d="M13.5 7H19" /></>,
  },
  {
    kind: "XOR", label: "XOR", key: "X",
    icon: <><path d="M4 1.5Q11 1 16 7Q11 13 4 12.5Q8 7 4 1.5Z" /><path d="M1.5 1.5Q5.5 7 1.5 12.5" /></>,
  },
  { kind: "AND", label: "AND", key: "A", icon: <path d="M3 1.5H10A5.5 5.5 0 0 1 10 12.5H3Z" /> },
  {
    kind: "OUTPUT", label: "Output", key: "O",
    icon: <><path d="M1 7H6.5" /><rect x="6.5" y="2" width="12" height="10" rx="2" /></>,
  },
];

const byLetter = new Map(choices.map((choice) => [choice.key.toLowerCase(), choice.kind]));

/** The menu of components, opened at the pointer. A choice lands where the menu opened. */
export function ComponentPicker() {
  const { model } = useEditorView();
  const at = useEditor((state) => (state.interaction.kind === "picking" ? state.interaction.at : undefined));
  const bounds = useEditor((state) => state.bounds);
  const menu = useRef<HTMLDivElement>(null);

  useOverlayPosition(menu, at && (({ height }) => ({
    left: at.x + 12,
    top: at.y + 12 + height <= bounds.height ? at.y + 12 : at.y - 12 - height,
  })), bounds);
  useLayoutEffect(() => {
    if (at) menu.current?.querySelector<HTMLButtonElement>("[data-place]")?.focus();
  }, [at]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = [...menu.current!.querySelectorAll<HTMLButtonElement>("[data-place]")];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const letter = event.key.toLowerCase();
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      items[(index + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    } else if (event.key === "Home" || event.key === "End") {
      items[event.key === "Home" ? 0 : items.length - 1].focus();
    } else if (event.key === "Enter" || event.key === " ") {
      void model.place(choices[Math.max(index, 0)].kind);
    } else if (event.key === "Tab") {
      model.closePicker(true);
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey && byLetter.has(letter)) {
      void model.place(byLetter.get(letter)!);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div
      ref={menu} id="component-picker" role="menu" aria-label="Add component" hidden={!at} onKeyDown={onKeyDown}
      className="absolute z-10 grid w-[172px] rounded-lg border border-border-strong bg-popover p-1 shadow-float"
    >
      {choices.map(({ kind, label, key, icon }) => (
        <Button
          key={kind} variant="ghost" role="menuitem" data-place={kind} aria-keyshortcuts={key}
          onClick={() => void model.place(kind)}
          className="h-[30px] w-full justify-start gap-2.5 rounded-[5px] pr-1.5 pl-2 text-[13px] font-medium
            focus-visible:bg-accent focus-visible:shadow-[inset_2px_0_0_var(--ink-strong)] focus-visible:ring-0
            focus-visible:outline-none"
        >
          <svg viewBox="0 0 20 14" aria-hidden="true" className="h-3.5 w-5 fill-none stroke-foreground stroke-[1.3]">
            {icon}
          </svg>
          {label}
          <Kbd className="ms-auto">{key}</Kbd>
        </Button>
      ))}
    </div>
  );
}
