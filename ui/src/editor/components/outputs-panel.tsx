import { useMemo } from "react";
import { componentValue } from "../model/editor-model";
import { useEditor, useEditorView } from "./editor-context";

export function OutputsPanel() {
  const { workspace: { active } } = useEditorView();
  const netlist = useEditor((state) => state.draft.netlist);
  const showExampleHint = netlist === active.exampleNetlist;
  const levels = useEditor((state) => state.levels);
  const unavailable = useEditor((state) => state.simulationProblem !== undefined);
  const outputs = useMemo(() => netlist.components.flatMap((part, index) =>
    part.type === "OUTPUT" ? [{ part, index }] : []), [netlist.components]);

  if (outputs.length === 0) return null;

  return (
    <section
      id="named-outputs" aria-labelledby="named-outputs-heading" tabIndex={0}
      aria-describedby={unavailable ? "named-outputs-unavailable" : undefined}
      className="flex max-h-24 flex-wrap items-baseline gap-x-5 gap-y-1 overflow-auto border-b bg-chrome px-4 py-1.5 text-xs focus-visible:-outline-offset-2"
    >
      <h2 id="named-outputs-heading" className="font-semibold">Outputs</h2>
      {unavailable && <p id="named-outputs-unavailable" className="report-error">Simulation unavailable</p>}
      <dl className="flex min-w-0 flex-wrap gap-x-5 gap-y-1">
        {outputs.map(({ part, index }) => {
          const value = unavailable ? "—" : String(componentValue(levels, part, index));
          return (
            <div key={part.id} className="flex max-w-full items-baseline gap-2">
              <dt className="[overflow-wrap:anywhere] text-muted-foreground">{part.id}</dt>
              <dd className="font-mono font-semibold">
                {value.includes("X") ? [...value].map((bit, lane) => bit === "X"
                  ? <span key={lane} className="signal-unknown">X</span> : bit) : value}
              </dd>
            </div>
          );
        })}
      </dl>
      {showExampleHint && !unavailable && <p className="text-muted-foreground">Turn on A and B. Watch Sum and Carry.</p>}
    </section>
  );
}
