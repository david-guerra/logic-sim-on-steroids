import { useEditorView } from "./editor-context";
import { Button } from "./ui/button";

export function SubcircuitNavigation() {
  const { workspace: { active, back, companion, navigationError, parentName } } = useEditorView();
  if (!parentName && !navigationError) return null;
  const placements = active.placements;
  const count = placements?.reduce((total, parent) => total + parent.count, 0) ?? 0;
  return (
    <section id="subcircuit-navigation" aria-label="Subcircuit navigation"
      className="[overflow-wrap:anywhere] flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-chrome px-4 py-1.5">
      {parentName && (
        <>
          <Button id="subcircuit-back" variant="outline" size="sm" onClick={back} disabled={!companion}
            aria-label={`Back to ${parentName}`} className="h-7">
            Back
          </Button>
          <strong>{active.saved?.name}</strong>
          {placements && <p className="text-xs text-muted-foreground" role="status">
            {placements.length === 0 ? "No direct placements in saved circuits." : (
              <>
                {count} {count === 1 ? "placement" : "placements"} in {placements.map(({ parentName, count }) =>
                  placements.length === 1 ? parentName : `${parentName} (${count})`).join(", ")}.
                {" "}Saved changes also reach dependent circuits.
              </>
            )}
          </p>}
        </>
      )}
      {navigationError && <p role="alert" className="report-error [overflow-wrap:anywhere]">{navigationError}</p>}
    </section>
  );
}
