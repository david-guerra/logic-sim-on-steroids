import { useMemo, useRef, useState } from "react";
import { componentValue } from "../model/editor-model";
import { BusValueField } from "./bus-value-field";
import { useEditor, useEditorView } from "./editor-context";

export function Bits({ value }: { value: string }) {
  return (
    <b className="signal-bits" data-level={value}>
      {value.includes("X") ? [...value].map((bit, lane) => bit === "X"
        ? <span key={lane} className="signal-unknown">X</span> : bit) : value}
    </b>
  );
}

export function LiveInput({ id, width, value }: { id: string; width: number; value: string }) {
  const { model } = useEditorView();
  const [editing, setEditing] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const bus = width > 1;
  const unavailable = value === "—";
  return (
    <div className="flex shrink-0 items-center">
      <button ref={button} type="button" disabled={unavailable}
        aria-label={bus ? `Edit ${id}, ${width} bits, ${value}` : `Toggle input ${id}`}
        aria-pressed={bus || unavailable ? undefined : value === "X" ? "mixed" : value === "1"}
        className="flex items-center gap-2 rounded-md px-2 py-1 enabled:hover:bg-background touch-target"
        onClick={() => bus ? setEditing(true) : void model.toggleInput(id)}>
        {id}
        {bus && <small>{width} bits</small>}
        {!editing && <Bits value={value} />}
      </button>
      {editing && <BusValueField label={`${id}, ${width}-bit value`} value={value}
        onCommit={word => model.setInputValue(id, word)}
        onClose={restore => {
          setEditing(false);
          if (restore) button.current?.focus();
        }} />}
    </div>
  );
}

export function SignalStrip() {
  const { workspace: { active } } = useEditorView();
  const netlist = useEditor(state => state.draft.netlist);
  const levels = useEditor(state => state.levels);
  const unavailable = useEditor(state => Boolean(state.simulationProblem || state.simulationError));
  const { inputs, outputs } = useMemo(() => {
    const ports = netlist.components.map((part, index) => ({ part, index, width: "width" in part ? part.width : 1 }));
    return { inputs: ports.filter(({ part }) => part.type === "INPUT"), outputs: ports.filter(({ part }) => part.type === "OUTPUT") };
  }, [netlist.components]);
  if (!inputs.length && !outputs.length) return null;

  const read = ({ part, index }: typeof inputs[number]) => unavailable ? "—" : String(componentValue(levels, part, index));
  return (
    <section id="named-outputs" aria-label="Live signals"
      className="signal-strip mx-auto mt-3 grid max-w-[calc(100%-24px)] shrink-0 items-center rounded-xl border bg-chrome p-1 text-xs shadow-xs">
      {unavailable && <p className="report-error px-2 font-medium">Simulation unavailable</p>}
      {inputs.length > 0 && (
        <div className="signal-group">
          <h2>Inputs</h2>
          <div id="named-inputs" className="signal-list" role="group" aria-label="Inputs" tabIndex={0}>
            {inputs.map(port => (
              <LiveInput key={`${port.part.id}-${port.width}-${unavailable}`} id={port.part.id} width={port.width} value={read(port)} />
            ))}
          </div>
        </div>
      )}
      {outputs.length > 0 && (
        <div className="signal-group">
          <h2>Outputs</h2>
          <dl className="signal-list gap-4 px-2" aria-label="Outputs" tabIndex={0}>
            {outputs.map(port => (
              <div key={port.part.id} className="flex shrink-0 items-center gap-2">
                <dt>{port.part.id}</dt>
                <dd><Bits value={read(port)} /></dd>
                {port.width > 1 && <dd><small>{port.width} bits</small></dd>}
              </div>
            ))}
          </dl>
        </div>
      )}
      {netlist === active.exampleNetlist && !unavailable &&
        <p className="px-3 text-muted-foreground max-lg:hidden">Turn on A and B. Watch Sum and Carry.</p>}
    </section>
  );
}
