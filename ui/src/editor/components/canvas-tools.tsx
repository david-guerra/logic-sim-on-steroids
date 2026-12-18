import { useSyncExternalStore, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";
import { canResetSimulation, canRunClock, hasClock } from "../model/editor-model";
import { sheetOpenerOf, type SheetOpener } from "./component-library";
import { useEditor, useEditorView } from "./editor-context";
import { useWideLayout } from "./use-wide-layout";
import { WorkspaceIcon } from "./workspace-icon";

/**
 * Select, Pan and Add. Beside the open library, Add opens the quick picker. On a narrower screen it opens the library
 * as a sheet, and A and a double-click still open the quick picker.
 */
export function CanvasTools({ libraryOpen, onAdd, onCloseLibrary }: {
  libraryOpen: boolean;
  onAdd(opener: SheetOpener): void;
  onCloseLibrary(): void;
}) {
  const view = useEditorView();
  const wide = useWideLayout();
  const { camera } = view.workspace;
  const hand = useSyncExternalStore(camera.subscribe, camera.isHand);
  const picking = useEditor((state) => state.interaction.kind === "picking");
  const placing = useEditor((state) => state.interaction.kind === "placing");
  const select = !hand && !placing && !picking;
  function switchTool(pan: boolean) {
    if (placing || view.model.getState().interaction.kind === "wiring") view.model.backOut();
    camera.setHand(pan);
    view.model.focusCanvas();
  }
  return (
    <div role="group" aria-label="Canvas tools"
      className="mx-3 flex flex-col self-center rounded-xl border bg-chrome p-1 shadow-xs max-sm:row-start-2 max-sm:mb-3 max-sm:flex-row max-sm:self-end">
      <Button variant={select ? "default" : "ghost"} size="icon-sm" className="touch-target" title="Select" aria-label="Select"
        aria-pressed={select} onClick={() => switchTool(false)}><WorkspaceIcon name="select" /></Button>
      <Button variant={hand ? "default" : "ghost"} size="icon-sm" className="touch-target" title="Pan" aria-label="Pan"
        aria-pressed={hand} onClick={() => switchTool(true)}><WorkspaceIcon name="hand" /></Button>
      <Button variant={placing || picking || libraryOpen ? "default" : "ghost"} size="icon-sm" className="touch-target"
        id="add-component" aria-label="Add component" title="Add component (A)" aria-keyshortcuts="A"
        aria-haspopup={wide ? "menu" : undefined} aria-expanded={wide ? picking : libraryOpen}
        aria-controls={wide ? "component-picker" : "component-library"}
        onClick={(event) => libraryOpen ? onCloseLibrary() : onAdd(sheetOpenerOf(event))}>
        <WorkspaceIcon name="add" />
      </Button>
    </div>
  );
}

/**
 * A simulation button with a visible shortcut hint. While `unavailableReason` is set, the button stays focusable,
 * ignores presses, reads as dimmed and dashed, and shows the reason as its tooltip.
 */
function SimulationButton({ shortcut, unavailableReason, title, onClick, className, children, ...props }:
  ComponentProps<typeof Button> & { shortcut: string; unavailableReason?: string }) {
  const unavailable = unavailableReason !== undefined;
  return (
    <Button variant="ghost" size="sm" aria-keyshortcuts={shortcut} aria-disabled={unavailable || undefined}
      title={unavailableReason ?? title} onClick={unavailable ? undefined : onClick}
      className={cn("touch-target border border-transparent aria-disabled:cursor-not-allowed aria-disabled:border-dashed "
        + "aria-disabled:border-current aria-disabled:opacity-50 aria-disabled:hover:bg-transparent", className)}
      {...props}>
      {children}
      <Kbd aria-hidden="true" className="max-sm:hidden [[data-variant=default]_&]:border-primary-foreground/50 [[data-variant=default]_&]:text-primary-foreground">
        {shortcut}
      </Kbd>
    </Button>
  );
}

/** Clock controls for a circuit with a CLOCK, and Reset while the circuit has an input or clock to restore. */
export function SimulationControls() {
  const { model } = useEditorView();
  const clocked = useEditor(hasClock);
  const canClock = useEditor(canRunClock);
  const canReset = useEditor(canResetSimulation);
  const playing = useEditor((state) => state.playing);
  if (!clocked && !canReset) return null;
  const unavailableReason = canClock ? undefined : "Simulation unavailable";
  return (
    <div role="group" aria-label="Simulation" className="flex items-center gap-0.5 rounded-xl border bg-chrome p-1 shadow-xs">
      {clocked && (
        <>
          <SimulationButton id="clock-playback" shortcut="P" variant={playing ? "default" : "ghost"}
            className="justify-start sm:min-w-[5.75rem]" title={playing ? "Pause clock (P)" : "Play clock (P)"}
            unavailableReason={unavailableReason} onClick={() => model.toggleClockPlayback()}>
            <WorkspaceIcon name={playing ? "pause" : "play"} />
            <span className="max-sm:sr-only">{playing ? "Pause" : "Play"}</span>
          </SimulationButton>
          <SimulationButton id="step-clock" shortcut="C" title="Step clock (C)"
            unavailableReason={unavailableReason ?? (playing ? "Pause to step the clock" : undefined)}
            onClick={() => void model.stepClock()}>
            <WorkspaceIcon name="step" /><span className="max-sm:sr-only">Step clock</span>
          </SimulationButton>
        </>
      )}
      {canReset && (
        <SimulationButton id="reset-simulation" shortcut="R" title="Reset simulation (R)"
          onClick={() => void model.resetSimulation()}>
          <WorkspaceIcon name="reset" /><span className="max-sm:sr-only">Reset simulation</span>
        </SimulationButton>
      )}
    </div>
  );
}

export function ZoomControls() {
  const { workspace: { camera } } = useEditorView();
  const scale = useSyncExternalStore(camera.subscribe, camera.zoomLevel);
  return (
    <div role="group" aria-label="Canvas zoom" className="ml-auto flex items-center rounded-xl border bg-chrome p-1 shadow-xs">
      <Button variant="ghost" size="icon-sm" className="touch-target" aria-label="Zoom out" title="Zoom out" onClick={() => camera.zoom(scale / 1.25)}>
        <WorkspaceIcon name="minus" />
      </Button>
      <Button variant="ghost" size="sm" className="w-14 font-mono touch-target" aria-label="Reset zoom to 100%" title="Reset zoom to 100%"
        onClick={() => camera.zoom(1)}>{Math.round(scale * 100)}%</Button>
      <Button variant="ghost" size="icon-sm" className="touch-target" aria-label="Zoom in" title="Zoom in" onClick={() => camera.zoom(scale * 1.25)}>
        <WorkspaceIcon name="add" />
      </Button>
      <Button variant="ghost" size="icon-sm" className="touch-target" aria-label="Fit circuit" title="Fit circuit (F)" aria-keyshortcuts="F"
        onClick={() => camera.restore()}><WorkspaceIcon name="fit" /></Button>
    </div>
  );
}
