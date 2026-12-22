import { useEditorView } from "./editor-context";

/** Below the header of an opened subcircuit: how many saved placements a save changes, and any navigation problem. */
export function SubcircuitNavigation() {
  const { workspace: { active, navigationError, parentName } } = useEditorView();
  if (!parentName && !navigationError) return null;
  const placements = active.placements;
  const count = placements?.reduce((total, parent) => total + parent.count, 0) ?? 0;
  const where = placements?.map(({ parentName, count }) => `${parentName} (${count})`).join(", ");
  return (
    <section id="subcircuit-navigation" aria-label="Subcircuit navigation"
      className="[overflow-wrap:anywhere] flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-b bg-chrome px-4 py-1 text-xs">
      {parentName && placements && <p className="text-muted-foreground" role="status"
        title={where ? `Used in ${where}. Saved changes also reach dependent circuits.` : undefined}>
        {count === 1 ? "1 placement · Saving changes it" : count ? `${count} placements · Saving changes all of them` : "0 placements"}
      </p>}
      {navigationError && <p role="alert" className="report-error [overflow-wrap:anywhere]">{navigationError}</p>}
    </section>
  );
}
