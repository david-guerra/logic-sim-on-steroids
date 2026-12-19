import type { ReactNode } from "react";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { MOD_KEY } from "./keys";

const shortcuts: [ReactNode, string][] = [
  [<Kbd>A</Kbd>, "Find a component in the library"],
  [<Kbd>/</Kbd>, "Find a saved circuit"],
  [<><Kbd>Enter</Kbd> on the canvas</>, "Place the part waiting in view"],
  [<Kbd>H</Kbd>, "Turn the Hand tool on or off. Esc or V turns it off"],
  [<><Kbd>Space</Kbd> + drag</>, "Pan while held, even over components"],
  ["Middle mouse", "Pan the canvas"],
  ["One finger on empty canvas", "Pan on touch. Two fingers pinch to zoom"],
  [<Kbd>F</Kbd>, "Fit the circuit in view"],
  ["Double-click canvas", "Add a component at the pointer"],
  [<><Kbd>Enter</Kbd> or <Kbd>Space</Kbd></>, "Select, toggle a focused switch, or start and finish a wire on a pin"],
  [<Kbd>T</Kbd>, "Toggle the selected or focused input"],
  [<Kbd>C</Kbd>, "Step clock"],
  [<Kbd>P</Kbd>, "Play or pause the clock"],
  [<Kbd>R</Kbd>, "Reset simulation"],
  [<Kbd>O</Kbd>, "Open the saved circuit for the selected subcircuit"],
  [<Kbd>F2</Kbd>, "Rename the selected component"],
  [<Kbd>Arrows</Kbd>, "Move the focused component"],
  [<Kbd>Delete</Kbd>, "Remove the selected component or wire"],
  [<><Kbd>{MOD_KEY}</Kbd> <Kbd>Z</Kbd></>, "Undo the last change to the circuit"],
  [<><Kbd>Shift</Kbd> <Kbd>{MOD_KEY}</Kbd> <Kbd>Z</Kbd></>, "Redo the change you undid"],
  [<Kbd>Esc</Kbd>, "Cancel the current action or clear the selection"],
];

export function ShortcutsPanel({ open, className }: { open: boolean; className?: string }) {
  return (
    <section
      id="shortcuts" aria-label="Keyboard shortcuts" hidden={!open}
      className={cn("absolute top-[58px] right-4 z-30 max-h-[calc(100dvh-70px)] w-[min(360px,calc(100%-32px))] overflow-auto rounded-lg border border-border-strong bg-popover px-3.5 py-2.5 shadow-float", className)}
    >
      <dl className="m-0 grid gap-1.5">
        {shortcuts.map(([keys, action]) => (
          <div key={action} className="grid grid-cols-[112px_1fr] items-baseline gap-2.5">
            <dt className="text-xs text-muted-foreground">{keys}</dt>
            <dd className="m-0 text-xs">{action}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
