import type { Automation, AutomationBlock, BlockId, Exit, LayoutOrder } from '@/shared/lib/automations/automation-listing';

/**
 * An automation's blocks on a grid and the lines between them, from the layout order Rust gives:
 * layer `n` is column `n`, a block's place in its layer is its row. Every block of a column has the
 * same width and every block of a row the same top, so the gaps between columns and between rows
 * hold no block, and every line runs only through them:
 *
 * - out of a block's right edge at its exit's height, into the gap after its column;
 * - to the next column: down or up that gap, then into the target's left edge;
 * - further: along the gap between two rows to the gap before the target's column, then in.
 *
 * Each vertical run has a lane of its own in its gap and each long run one in its row gap, so lines
 * from different blocks never share a run. The words of a block, its exit names included, sit
 * inside its own rectangle, so a line that misses every block misses every word. Linear in the
 * blocks and lines.
 */

export interface ChainMetrics {
  blockWidth: number;
  blockHeight: number;
  /** The narrowest gap between two columns; a gap with many lanes grows. */
  columnGap: number;
  /** The shortest gap between two rows. */
  rowGap: number;
  /** The distance between two lanes of one gap. */
  laneSpacing: number;
}

/** A chain drawn with every block's words, at the default text size: a block holds its kind and three lines. */
export const WORDED_CHAIN: ChainMetrics = { blockWidth: 160, blockHeight: 104, columnGap: 36, rowGap: 20, laneSpacing: 12 };
/** A chain drawn as its blocks' shapes alone, at the default text size. */
export const SHAPES_CHAIN: ChainMetrics = { blockWidth: 26, blockHeight: 20, columnGap: 12, rowGap: 8, laneSpacing: 4 };
/** The narrowest a worded block gets, at the default text size, before a chain wider than its frame scrolls. */
export const NARROWEST_WORDED_BLOCK_WIDTH = 136;

/** `metrics` at a text size `textScale` times the default: a block grows with the words inside it. */
export function metricsAtTextScale(metrics: ChainMetrics, textScale: number): ChainMetrics {
  return {
    blockWidth: metrics.blockWidth * textScale,
    blockHeight: metrics.blockHeight * textScale,
    columnGap: metrics.columnGap * textScale,
    rowGap: metrics.rowGap * textScale,
    laneSpacing: metrics.laneSpacing * textScale,
  };
}

/**
 * The block width at which a chain laid out `chainWidth` wide in `columns` columns of `blockWidth`
 * fits `frameWidth`, no narrower than `narrowest`. The gaps between columns keep their widths.
 */
export function blockWidthToFit(chainWidth: number, columns: number, blockWidth: number, frameWidth: number, narrowest: number): number {
  if (columns === 0 || chainWidth <= frameWidth) return blockWidth;
  const gaps = chainWidth - columns * blockWidth;
  return Math.max(Math.min(narrowest, blockWidth), Math.floor((frameWidth - gaps) / columns));
}

export interface PlacedBlock {
  id: BlockId;
  block: AutomationBlock;
  column: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface RoutedLine {
  from: BlockId;
  exit: Exit;
  to: BlockId;
  /** Corners in order, from the source's edge to the target's edge; each run is level or upright. */
  points: Point[];
}

export interface ChainGeometry {
  width: number;
  height: number;
  columns: number;
  blocks: PlacedBlock[];
  lines: RoutedLine[];
}

/** How far down a block's right edge an exit leaves it: a Branch's yes and a For each's body above its no and after. */
export function exitHeightRatio(exit: Exit): number {
  if (exit === 'yes' || exit === 'body') return 1 / 3;
  if (exit === 'no' || exit === 'after') return 2 / 3;
  return 1 / 2;
}

/**
 * How far down its left edge a line enters a block: its middle, or lower when the block left of it
 * in its row sends a line elsewhere out of its own middle, whose run would otherwise meet this one.
 */
const ENTRY_RATIO = 1 / 2;
const ENTRY_RATIO_BELOW = 5 / 6;

interface Slot {
  column: number;
  row: number;
}

/** Lane keys per gap, in first-claimed order. */
type Lanes = Map<number, Map<string, number>>;

/** The lane of `key` in `gap`: a key claimed again gets the lane it already holds. */
function claimLane(lanes: Lanes, gap: number, key: string): number {
  let inGap = lanes.get(gap);
  if (!inGap) {
    inGap = new Map();
    lanes.set(gap, inGap);
  }
  const held = inGap.get(key);
  if (held !== undefined) return held;
  inGap.set(key, inGap.size);
  return inGap.size - 1;
}

const laneCount = (lanes: Lanes, gap: number) => lanes.get(gap)?.size ?? 0;

interface PlannedLine {
  from: Slot & { id: BlockId };
  to: Slot & { id: BlockId };
  exit: Exit;
  outLane: number;
  /** For a line that skips columns: its lane in the row gap and its lane in the gap before the target. */
  long: { gutter: number; gutterLane: number; inLane: number } | null;
}

export function layoutChain(automation: Automation, order: LayoutOrder, metrics: ChainMetrics): ChainGeometry {
  const byId = new Map(automation.blocks.map((block) => [block.id, block]));
  const slots = new Map<BlockId, Slot>();
  order.layers.forEach((layer, column) => layer.forEach((id, row) => slots.set(id, { column, row })));
  const columns = order.layers.length;
  const rows = Math.max(0, ...order.layers.map((layer) => layer.length));

  // Column gap `c` lies right of column `c`; row gap `r` lies above row `r` (gap `rows` below the last).
  const columnLanes: Lanes = new Map();
  const rowLanes: Lanes = new Map();
  const planned: PlannedLine[] = [];
  for (const line of automation.lines) {
    const from = slots.get(line.from);
    const to = slots.get(line.to);
    if (!from || !to || to.column <= from.column) continue;
    const outLane = claimLane(columnLanes, from.column, `out:${line.from}:${line.exit}`);
    let long: PlannedLine['long'] = null;
    if (to.column > from.column + 1) {
      const gutter = Math.max(from.row, to.row);
      long = {
        gutter,
        gutterLane: claimLane(rowLanes, gutter, `${line.from}:${line.exit}>${line.to}`),
        inLane: claimLane(columnLanes, to.column - 1, `in:${line.to}`),
      };
    }
    planned.push({ from: { ...from, id: line.from }, to: { ...to, id: line.to }, exit: line.exit, outLane, long });
  }

  const gapWidth = (lanes: number) => Math.max(metrics.columnGap, (lanes + 1) * metrics.laneSpacing);
  const gutterHeight = (gutter: number) => {
    const lanes = laneCount(rowLanes, gutter);
    const inner = gutter > 0 && gutter < rows;
    if (lanes === 0) return inner ? metrics.rowGap : 0;
    return Math.max(inner ? metrics.rowGap : 0, (lanes + 1) * metrics.laneSpacing);
  };

  const columnX: number[] = [];
  let x = 0;
  for (let column = 0; column < columns; column += 1) {
    columnX.push(x);
    x += metrics.blockWidth + (column < columns - 1 ? gapWidth(laneCount(columnLanes, column)) : 0);
  }
  const width = x;
  const rowY: number[] = [];
  const gutterTop: number[] = [];
  let y = 0;
  for (let row = 0; row <= rows; row += 1) {
    gutterTop.push(y);
    y += gutterHeight(row);
    if (row < rows) {
      rowY.push(y);
      y += metrics.blockHeight;
    }
  }
  const height = y;

  const blocks: PlacedBlock[] = [];
  for (const [id, slot] of slots) {
    const block = byId.get(id);
    if (!block) continue;
    blocks.push({ id, block, ...slot, x: columnX[slot.column]!, y: rowY[slot.row]!, width: metrics.blockWidth, height: metrics.blockHeight });
  }

  const laneX = (gap: number, lane: number) => {
    const left = columnX[gap]! + metrics.blockWidth;
    const span = columnX[gap + 1]! - left;
    return left + (span * (lane + 1)) / (laneCount(columnLanes, gap) + 1);
  };
  const laneY = (gutter: number, lane: number) => gutterTop[gutter]! + (gutterHeight(gutter) * (lane + 1)) / (laneCount(rowLanes, gutter) + 1);

  const atSlot = new Map<string, BlockId>();
  for (const [id, slot] of slots) atSlot.set(`${slot.column}:${slot.row}`, id);
  /** Blocks whose middle a line elsewhere from the block left of them would meet. */
  const enteredBelow = new Set<BlockId>();
  for (const { from, to, exit } of planned) {
    if (exitHeightRatio(exit) !== ENTRY_RATIO) continue;
    const beside = atSlot.get(`${from.column + 1}:${from.row}`);
    if (beside !== undefined && beside !== to.id) enteredBelow.add(beside);
  }

  const lines: RoutedLine[] = planned.map(({ from, to, exit, outLane, long }) => {
    const startX = columnX[from.column]! + metrics.blockWidth;
    const startY = rowY[from.row]! + metrics.blockHeight * exitHeightRatio(exit);
    const endX = columnX[to.column]!;
    const endY = rowY[to.row]! + metrics.blockHeight * (enteredBelow.has(to.id) ? ENTRY_RATIO_BELOW : ENTRY_RATIO);
    const outX = laneX(from.column, outLane);
    const points: Point[] = [{ x: startX, y: startY }, { x: outX, y: startY }];
    if (long) {
      const runY = laneY(long.gutter, long.gutterLane);
      const inX = laneX(to.column - 1, long.inLane);
      points.push({ x: outX, y: runY }, { x: inX, y: runY }, { x: inX, y: endY });
    } else {
      points.push({ x: outX, y: endY });
    }
    points.push({ x: endX, y: endY });
    return { from: from.id, exit, to: to.id, points: corners(points) };
  });

  return { width, height, columns, blocks, lines };
}

/** The points where the line turns, with its ends: a repeated point or one on a straight run is dropped. */
function corners(points: Point[]): Point[] {
  const kept: Point[] = [];
  for (const point of points) {
    const last = kept.at(-1);
    if (last && last.x === point.x && last.y === point.y) continue;
    const before = kept.at(-2);
    if (before && last && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))) kept.pop();
    kept.push(point);
  }
  return kept;
}
