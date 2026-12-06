import { Kbd } from "@/components/ui/kbd";
import { useEditor } from "./editor-context";

export function EmptyBoard() {
  const empty = useEditor((state) => state.draft.netlist.components.length === 0 && state.interaction.kind !== "picking");
  return (
    <div
      id="empty-board" hidden={!empty}
      className="pointer-events-none absolute inset-0 grid place-content-center text-center leading-[1.8] text-muted-foreground"
    >
      <p className="m-0">
        Double-click anywhere to add a component.<br />You can also right-click or press <Kbd>A</Kbd>.
      </p>
    </div>
  );
}
