import { cn } from "@/shared/lib/cn";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";

/**
 * A concept's kind silhouette as the map draws it: the recent-change stroke when it changed in
 * the last day, and an amber corner when its code changed after its document.
 */
export function ConceptGlyph({
  kind,
  size,
  recent = false,
  stale = false,
}: {
  kind: string;
  size: number;
  recent?: boolean;
  stale?: boolean;
}) {
  return (
    <span
      data-stale={stale ? "true" : undefined}
      className={cn(
        "relative inline-grid flex-none place-items-center",
        stale &&
          "after:absolute after:-top-px after:-right-0.5 after:border-t-[5px] after:border-l-[5px] after:border-l-transparent after:border-t-[color:var(--color-amber-source-a90)] after:content-['']",
      )}
    >
      <OntologyMapKindGlyph kind={kind} size={size} tone={recent ? "recent" : undefined} />
    </span>
  );
}
