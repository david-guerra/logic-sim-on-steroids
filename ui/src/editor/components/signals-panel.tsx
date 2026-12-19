import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { componentValue } from "../model/editor-model";
import { useEditor, useEditorView } from "./editor-context";
import { Bits, LiveInput } from "./signal-strip";
import { WorkspaceIcon } from "./workspace-icon";

/**
 * The Signals side panel's live view: every input to set and every output to read, while the canvas keeps showing
 * the same values on the circuit. It opens from the header and sits beside the canvas, or over it on a phone.
 */
export function SignalsPanel({ open, overlay, onClose }: { open: boolean; overlay: boolean; onClose(returnFocus: boolean): void }) {
  const { workspace: { active } } = useEditorView();
  const netlist = useEditor((state) => state.draft.netlist);
  const levels = useEditor((state) => state.levels);
  const unavailable = useEditor((state) => Boolean(state.simulationProblem || state.simulationError));
  const { inputs, outputs } = useMemo(() => {
    const ports = netlist.components.map((part, index) => ({ part, index, width: "width" in part ? part.width : 1 }));
    return { inputs: ports.filter(({ part }) => part.type === "INPUT"), outputs: ports.filter(({ part }) => part.type === "OUTPUT") };
  }, [netlist.components]);
  const read = ({ part, index }: typeof inputs[number]) => unavailable ? "—" : String(componentValue(levels, part, index));

  return (<>
    {open && overlay && <div aria-hidden="true" className="absolute inset-0 z-30 bg-black/10" onClick={() => onClose(false)} />}
    {/* The panel scrolls as one region, so it takes focus to scroll from the keyboard. */}
    <aside id="signals" aria-labelledby="signals-title" hidden={!open} tabIndex={0}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.stopPropagation();
        onClose(true);
      }}
      className={overlay
        ? "absolute inset-x-2 bottom-2 z-40 flex max-h-[72%] flex-col overflow-y-auto rounded-xl border bg-background shadow-float outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        : "flex w-[280px] shrink-0 flex-col overflow-y-auto border-l bg-background outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"}>
      <div className="flex items-center justify-between border-b px-3.5 py-2">
        <h2 id="signals-title" className="text-[15px] font-semibold tracking-tight">Signals</h2>
        <Button variant="ghost" size="icon-sm" className="touch-target" aria-label="Close Signals" title="Close Signals"
          onClick={() => onClose(true)}>
          <WorkspaceIcon name="close" size={16} />
        </Button>
      </div>
      {unavailable && <p className="report-error border-b px-3.5 py-2 text-xs font-medium">Simulation unavailable</p>}
      {inputs.length > 0 && (
        <section className="border-b px-2.5 py-2.5">
          <h3 className="px-1 pb-1 text-xs font-semibold text-muted-foreground">Inputs</h3>
          <div id="signal-inputs" role="group" aria-label="Inputs" className="grid font-mono text-xs [&_button]:w-full [&_button]:justify-between">
            {inputs.map((port) => (
              <LiveInput key={`${port.part.id}-${port.width}-${unavailable}`} id={port.part.id} width={port.width} value={read(port)} />
            ))}
          </div>
        </section>
      )}
      {outputs.length > 0 && (
        <section className="border-b px-2.5 py-2.5">
          <h3 className="px-1 pb-1 text-xs font-semibold text-muted-foreground">Outputs</h3>
          <dl id="signal-outputs" aria-label="Outputs" className="grid font-mono text-xs">
            {outputs.map((port) => (
              <div key={port.part.id} className="flex min-h-8 items-center gap-2 px-2">
                <dt className="min-w-0 flex-1 truncate">{port.part.id}</dt>
                {port.width > 1 && <dd className="font-sans text-[11px] text-muted-foreground">{port.width} bits</dd>}
                <dd className="signal-value"><Bits value={read(port)} /></dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <p className="px-3.5 py-3 text-xs text-muted-foreground">
        {!inputs.length && !outputs.length ? "Add an input or output to see its live value here."
          : netlist === active.exampleNetlist && !unavailable ? "Turn on A and B. Watch Sum and Carry."
          : "Values update as inputs change and clocks step."}
      </p>
    </aside>
  </>);
}
