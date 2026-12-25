/**
 * Kind silhouettes drawn as shrunk copies of the canvas nodes, with the `--map-node-*` tokens. In `shared/ui` so several widgets reuse one rendering.
 * The single facade for DOM kind glyphs: it reads `useGlyphSet()`, and only the render style
 * changes between sets, never the kind-to-silhouette mapping. A kind the map does not draw
 * takes the vault tree's page mark, not a borrowed silhouette.
 */

import { FileText } from "lucide-react";

import { useGlyphSet, type GlyphSet } from "@/shared/lib/preferences/canvas-appearance-preferences";

export type OntologyMapRenderableKind = "project" | "domain" | "capability" | "element";

export function isOntologyMapRenderableKind(kind: string): kind is OntologyMapRenderableKind {
  return (
    kind === "project" ||
    kind === "domain" ||
    kind === "capability" ||
    kind === "element"
  );
}

function hexPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = ((i * 60 - 90) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(" ");
}

export const MAP_KIND_GLYPH_SIZE = 15;

/** How far each silhouette stands in from the top of its box, at `MAP_KIND_GLYPH_SIZE`. */
const INSET: Record<OntologyMapRenderableKind, number> = { project: 1.2, domain: 3.4, capability: 1.6, element: 2.4 };

/** How far a mark drawn with a `strokeWidth` of its own reaches up and down from its centre. */
export function mapKindGlyphReach(kind: OntologyMapRenderableKind, size: number): number {
  return size / 2 - INSET[kind] * insetScale(kind, size);
}

/** The two square silhouettes keep their proportions as they grow; the round ones only touch their box. */
function insetScale(kind: OntologyMapRenderableKind, size: number): number {
  return kind === "domain" || kind === "element" ? size / MAP_KIND_GLYPH_SIZE : 1;
}

export function OntologyMapKindGlyph({
  kind,
  size = MAP_KIND_GLYPH_SIZE,
  className,
  glyphSet,
  tone,
  strokeWidth,
}: {
  kind: string;
  size?: number;
  className?: string;
  glyphSet?: GlyphSet;
  /** `recent` strokes the silhouette in the map's recent-change ink, the state the map draws on the same shape. */
  tone?: "recent";
  /** For a mark drawn larger than a list's: its own stroke, with the silhouette's proportions kept. */
  strokeWidth?: number;
}) {
  const preferredSet = useGlyphSet();
  const activeSet = glyphSet ?? preferredSet;
  const line = activeSet === "line";
  if (!isOntologyMapRenderableKind(kind)) {
    return (
      <FileText
        size={size}
        strokeWidth={1}
        absoluteStrokeWidth
        color="var(--color-text-quaternary)"
        aria-hidden="true"
        data-kind-glyph="document"
        data-glyph-set={activeSet}
        className={className ?? "shrink-0"}
      />
    );
  }
  const resolved: OntologyMapRenderableKind = kind;
  const strokeColor = tone === "recent" ? "var(--map-recent-change)" : `var(--map-node-stroke-${resolved})`;
  const common = {
    fill: line ? "none" : `var(--map-node-fill-${resolved})`,
    stroke: strokeColor,
    strokeWidth: strokeWidth ?? (line ? 1 : 1.25),
    vectorEffect: "non-scaling-stroke" as const,
  };
  const s = size;
  const c = s / 2;
  const k = strokeWidth === undefined ? 1 : insetScale(resolved, s);
  return (
    <svg
      width={s}
      height={s}
      viewBox={`0 0 ${s} ${s}`}
      aria-hidden="true"
      data-kind-glyph={resolved}
      data-glyph-set={activeSet}
      data-tone={tone}
      className={className ?? "shrink-0"}
    >
      {resolved === "project" ? (
        <polygon points={hexPoints(c, c, c - INSET.project)} {...common} />
      ) : resolved === "domain" ? (
        <rect x={1} y={INSET.domain * k} width={s - 2} height={s - 2 * INSET.domain * k} rx={1.6 * k} {...common} />
      ) : resolved === "capability" ? (
        <circle cx={c} cy={c} r={c - INSET.capability} {...common} />
      ) : (
        <g>
          <rect x={INSET.element * k} y={INSET.element * k} width={s - 2 * INSET.element * k} height={s - 2 * INSET.element * k} rx={1.4 * k} {...common} />
          {/* The via-hole dot: filled in the geometric set, stroked in the line set. */}
          {line ? (
            <circle cx={c} cy={c} r={1.5} fill="none" stroke={strokeColor} strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ) : (
            <circle cx={c} cy={c} r={1.5} fill="var(--map-node-hole-fill)" stroke="none" />
          )}
        </g>
      )}
    </svg>
  );
}
