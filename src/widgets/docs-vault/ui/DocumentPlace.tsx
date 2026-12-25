import {
  mapKindGlyphReach,
  OntologyMapKindGlyph,
  type OntologyMapRenderableKind,
} from '@/shared/ui/ontology-node/map-kind-glyph';

/** Where a document stands on the map: its own kind, and what it belongs to. */
export interface DocumentPlace {
  /** Null for a document that is not on the map. */
  kind: OntologyMapRenderableKind | null;
  /** The domain of a capability or an element, the project of a domain. */
  holder: { kind: OntologyMapRenderableKind; name: string; /** Null for a name no document of the folder has. */ slug: string | null } | null;
}

const HOLDER_SIZE = 16;
const OWN_SIZE = 26;
/** The head's first line is 32px and the title's 30px, 6px under it (`DocumentHead`). */
const HOLDER_CENTRE = 16;
const OWN_CENTRE = 53;
const LINE_WIDTH = 1.5;

/** A small piece of the map beside a document's title: its shape, joined by a line to the shape of what holds it. */
export function DocumentPlaceMarks({ kind, holder }: { kind: OntologyMapRenderableKind; holder: OntologyMapRenderableKind | null }) {
  const lineTop = holder ? HOLDER_CENTRE + mapKindGlyphReach(holder, HOLDER_SIZE) : 0;
  return (
    <span aria-hidden data-testid="docs-place" data-holder={holder ?? undefined} className="pointer-events-none absolute top-0 right-full mr-2 block w-[26px]">
      {holder ? (
        <>
          <span className="absolute left-[5px]" style={{ top: HOLDER_CENTRE - HOLDER_SIZE / 2 }}>
            <OntologyMapKindGlyph kind={holder} size={HOLDER_SIZE} strokeWidth={1.25} className="block" />
          </span>
          <span
            className="absolute bg-[color:var(--map-node-stroke-project)]"
            style={{
              top: lineTop,
              height: OWN_CENTRE - mapKindGlyphReach(kind, OWN_SIZE) - lineTop,
              left: (OWN_SIZE - LINE_WIDTH) / 2,
              width: LINE_WIDTH,
            }}
          />
        </>
      ) : null}
      <span className="absolute left-0" style={{ top: OWN_CENTRE - OWN_SIZE / 2 }}>
        <OntologyMapKindGlyph kind={kind} size={OWN_SIZE} strokeWidth={1.75} className="block" />
      </span>
    </span>
  );
}

/** A document's file: the folder gives way first, the name last. */
export function DocumentPath({ path, testId }: { path: string; testId: string }) {
  const nameAt = path.lastIndexOf('/') + 1;
  return (
    <span data-testid={testId} title={path} className="flex min-w-0 font-mono text-body leading-body text-[color:var(--color-text-tertiary)]">
      {nameAt > 0 ? <span className="min-w-0 shrink-[999] truncate">{path.slice(0, nameAt)}</span> : null}
      <span className="min-w-0 truncate font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{path.slice(nameAt)}</span>
    </span>
  );
}
