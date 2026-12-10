import { cn } from "@/shared/lib/cn";
import { OntologyMapKindGlyph } from "@/shared/ui/ontology-node/map-kind-glyph";

/**
 * A concept's kind silhouette as the map draws it, with an amber corner when its code changed
 * after its document; the corner names itself on hover, so no legend has to.
 */
export function ConceptGlyph({
  kind,
  size,
  stale = false,
  staleLabel,
}: {
  kind: string;
  size: number;
  stale?: boolean;
  /** What the amber corner means, as the glyph's title while it is drawn. */
  staleLabel?: string;
}) {
  return (
    <span
      data-stale={stale ? "true" : undefined}
      title={stale ? staleLabel : undefined}
      className={cn(
        "relative inline-grid flex-none place-items-center",
        stale &&
          "after:absolute after:-top-px after:-right-0.5 after:border-t-[5px] after:border-l-[5px] after:border-l-transparent after:border-t-[color:var(--color-amber-source-a90)] after:content-['']",
      )}
    >
      <OntologyMapKindGlyph kind={kind} size={size} />
    </span>
  );
}
