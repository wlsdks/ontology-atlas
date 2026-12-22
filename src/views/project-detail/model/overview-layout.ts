import { compositionMetrics, hiddenConcepts, layoutComposition, namingHeight, unnamedDomains, type CompositionLayout } from "./composition-layout";
import type { DomainCompositionRow } from "./domain-composition";

/** Pairs the band lists at most; the header counts the rest. */
export const RELATION_PAIRS_MAX = 3;

/**
 * The band's height in px for `rows` pairs, from the rem sizes it is drawn with: 12px pads and a
 * 1px border round a 20px header, 10px down to the rows, each 40px tall and 6px apart (one 20px
 * line when no pair exists). The map gives this height up to it.
 */
export function relationsBandHeight(rows: number, remScale: number): number {
  const body = rows === 0 ? 20 : rows * 40 + (rows - 1) * 6;
  return Math.ceil((24 + 20 + 10 + body) * remScale) + 2;
}

/** Between the map and the relations band below it, in px at a 16px root (`gap-3`). */
const BAND_GAP_PX = 12;

/**
 * The map's layout beside the relations band (`pairCount` null when no band is drawn): the band lists
 * fewer pairs, one at least, before the map folds a concept or drops to chips for it. At most
 * RELATION_PAIRS_MAX layouts.
 */
function layoutWithBand(
  domains: readonly DomainCompositionRow[],
  frame: { width: number; height: number },
  pairCount: number | null,
  looseTitle: string,
  remScale: number,
): { layout: CompositionLayout; bandRows: number } {
  const metrics = compositionMetrics(remScale);
  const layoutBeside = (rows: number) => {
    const bandRoom = pairCount === null ? 0 : relationsBandHeight(rows, remScale) + BAND_GAP_PX * remScale;
    return layoutComposition(domains, { width: frame.width, height: Math.max(metrics.rowFloor, frame.height - bandRoom) }, looseTitle, metrics);
  };
  const pairs = pairCount ?? 0;
  const fewest = Math.min(1, pairs);
  const tightest = layoutBeside(fewest);
  for (let rows = Math.min(RELATION_PAIRS_MAX, pairs); rows > fewest; rows -= 1) {
    const beside = layoutBeside(rows);
    if (hiddenConcepts(beside) <= hiddenConcepts(tightest) && beside.mode === tightest.mode) return { layout: beside, bandRows: rows };
  }
  return { layout: tightest, bandRows: fewest };
}

/** The overflow line under the map, its text step plus the gap above it, in px at a 16px root. */
const OVERFLOW_LINE_PX = 32;
/** Each pass drops at least one domain into the line; past this the last fold stays a column. */
const OVERFLOW_PASSES = 3;

interface OverviewLayout {
  layout: CompositionLayout;
  bandRows: number;
  overflow: DomainCompositionRow[];
}

/**
 * The map without a "+N domains" column: a domain no row has room for is named on one line under the
 * map instead, and the rows lay out again without it. At most OVERFLOW_PASSES layouts by `layOut`,
 * which is told what the line takes from the height.
 */
function layoutWithOverflowLine(
  domains: readonly DomainCompositionRow[],
  remScale: number,
  layOut: (shown: readonly DomainCompositionRow[], linePx: number) => { layout: CompositionLayout; bandRows: number },
): OverviewLayout {
  let shown = domains;
  const overflow: DomainCompositionRow[] = [];
  for (let pass = 1; ; pass += 1) {
    const result = layOut(shown, overflow.length > 0 ? OVERFLOW_LINE_PX * remScale : 0);
    const folded = result.layout.blocks.flatMap((block) => (block.kind === "folded-domains" ? block.domains : []));
    if (folded.length === 0 || pass === OVERFLOW_PASSES) return { ...result, overflow };
    const foldedIds = new Set(folded.map((domain) => domain.id));
    overflow.push(...folded);
    shown = shown.filter((domain) => !foldedIds.has(domain.id));
  }
}

/**
 * The map and the band in the window's rest while every domain names enough of what it holds there;
 * otherwise the map takes the height that needs, the band follows whole, and the page scrolls.
 */
export function overviewLayout(domains: readonly DomainCompositionRow[], frame: { width: number; height: number }, pairCount: number | null, looseTitle: string, remScale: number): OverviewLayout {
  const inWindow = layoutWithOverflowLine(domains, remScale, (shown, linePx) =>
    layoutWithBand(shown, { width: frame.width, height: frame.height - linePx }, pairCount, looseTitle, remScale));
  if (unnamedDomains(inWindow.layout) === 0 && inWindow.overflow.length === 0) return inWindow;
  const metrics = compositionMetrics(remScale);
  const scrolled = layoutWithOverflowLine(domains, remScale, (shown, linePx) => ({
    layout: layoutComposition(shown, { width: frame.width, height: Math.max(frame.height - linePx, namingHeight(shown, frame.width, looseTitle, metrics)) }, looseTitle, metrics),
    bandRows: Math.min(RELATION_PAIRS_MAX, pairCount ?? 0),
  }));
  const gains = unnamedDomains(scrolled.layout) < unnamedDomains(inWindow.layout) || scrolled.overflow.length < inWindow.overflow.length;
  return gains ? scrolled : inWindow;
}
