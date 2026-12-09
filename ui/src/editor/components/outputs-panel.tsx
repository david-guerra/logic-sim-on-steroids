import { useMemo } from "react";
import { componentValue } from "../model/editor-model";
import { useEditor } from "./editor-context";

export function OutputsPanel() {
  const components = useEditor((state) => state.draft.netlist.components);
  const levels = useEditor((state) => state.levels);
  const unavailable = useEditor((state) => state.simulationProblem !== undefined);
  const outputs = useMemo(() => components.flatMap((part, index) =>
    part.type === "OUTPUT" ? [{ part, index }] : []), [components]);

  if (outputs.length === 0) return null;

  return (
    <section
      id="named-outputs" aria-labelledby="named-outputs-heading" tabIndex={0}
      aria-describedby={unavailable ? "named-outputs-unavailable" : undefined}
      className="flex max-h-24 flex-wrap items-baseline gap-x-5 gap-y-1 overflow-auto border-b bg-chrome px-4 py-1.5 text-xs focus-visible:-outline-offset-2"
    >
      <h2 id="named-outputs-heading" className="font-semibold">Outputs</h2>
      {unavailable && <p id="named-outputs-unavailable" className="text-muted-foreground">Simulation unavailable</p>}
      <dl className="flex min-w-0 flex-wrap gap-x-5 gap-y-1">
        {outputs.map(({ part, index }) => (
          <div key={part.id} className="flex max-w-full items-baseline gap-2">
            <dt className="[overflow-wrap:anywhere] text-muted-foreground">{part.id}</dt>
            <dd className="font-mono font-semibold">{unavailable ? "—" : componentValue(levels, part, index)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
