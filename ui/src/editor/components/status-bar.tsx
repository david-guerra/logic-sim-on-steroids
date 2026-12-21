import { statusText } from "../model/editor-model";
import { useEditor } from "./editor-context";

const levels = [["1", "1 High"], ["0", "0 Low"], ["X", "X Unknown"]] as const;

export function StatusBar() {
  const status = useEditor(statusText);
  const quiet = useEditor((state) => !state.announcement && !state.selection &&
    ["idle", "placing", "pasting"].includes(state.interaction.kind));
  const failed = useEditor(({ simulationProblem, simulationError }) => Boolean(simulationProblem || simulationError));
  return (
    <footer className="flex min-h-8 items-center justify-between gap-x-4 gap-y-2 border-t bg-background px-4 text-xs text-muted-foreground max-sm:flex-wrap max-sm:py-1.5">
      {/* On a phone the message wraps. Two reserved lines keep the controls above from moving under a finger. */}
      <div id="status" className="[overflow-wrap:anywhere] max-sm:min-h-[2lh] max-sm:basis-full">
        <p className={quiet ? "sr-only" : undefined} hidden={failed}>{status}</p>
        <p role="alert" className="report-error">{failed ? status : null}</p>
      </div>
      <div className="legend flex gap-3.5 text-[11px] leading-none font-medium" aria-label="Signal legend">
        {levels.map(([level, label]) => (
          <span key={level} data-level={level} className="inline-flex items-center gap-1.5 text-foreground">
            <svg viewBox="0 0 24 8" className="h-2 w-6" aria-hidden="true"><path d="M1 4H23" /></svg>
            {label}
          </span>
        ))}
      </div>
    </footer>
  );
}
