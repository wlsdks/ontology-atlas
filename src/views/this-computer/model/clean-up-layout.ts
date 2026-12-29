import { byBytes, gbOf, type CleanUpBranch, type CleanUpRow, type CleanUpRows } from './clean-up-rows';
import { evenRows } from './ports';

const GAP = 4;
const TILE_END = 16;
const LEAST_BAR = 28;
/** What stands in a bar's place for less than 1 GB, or for a size that is not known. */
const NO_BAR = 72;
const STOP_PRESS = 112;
const STOP_QUESTION = 316;
const NARROW_CONTENT = 1000;
const LEAST_KEPT_WIDTH = 272;
const MOST_KEPT_IN_A_LINE = 4;
const MOST_WHILE_FEW = { tiles: 12, inALine: 3 };
/** Of a tile on a page without a single bar, where height would hold nothing. */
const ROW_WITHOUT_BARS = 56;
/** Rows lower than this give the kept worktrees one line alone. */
const EASY_ROW = 80;
const MOST_BAR = 60;
/** A bar gives up at most a fifth of its length where that saves a line. */
const LEAST_SCALE = 0.8;
/** Of the 12 px mono letters a branch is written in, and what stands around each name. */
const LETTER = 7.6;
const AROUND_BRANCH = 44;
const MORE_BRANCHES = 120;

/** All that stands over the first heading, the row of the rule and its distances, but the drawn disk. */
const FIXED = 185 - 48;
const OVER_THE_RULE = 60;
const HEADING = 36;

interface Placed {
  /** The width it cannot do without, and its share of the line. */
  need: number;
  /** With its share of what the line has to spare. */
  width: number;
}
export interface RowTile extends Placed {
  kind: 'row';
  row: CleanUpRow;
  /** 0: no bar is drawn. */
  barWidth: number;
}
export interface BranchesTile extends Placed {
  kind: 'branches';
  shown: readonly CleanUpBranch[];
  more: number;
}
export type Tile = RowTile | BranchesTile;
/** `toggle` folds and unfolds the kept worktrees that one line has no room for. */
export interface KeptPlace {
  of: CleanUpRow | 'toggle';
  width: number;
}

export interface CleanUpLayout {
  nameWidth: number;
  diskHeight: number;
  rowHeight: number;
  barHeight: number;
  keptHeight: number;
  groupGap: number;
  /** Line after line, each as wide as the page. */
  merged: readonly Tile[];
  cache: readonly Tile[];
  /** The kept worktrees as rows on the scale of the page, once nothing can go. */
  keptRows: readonly Tile[];
  kept: readonly KeptPlace[];
  /** The kept worktrees that stand behind the toggle. */
  keptBehind: number;
  /** Nothing on the page is drawn as a bar: its lines are low, and what follows them comes at once. */
  isWithoutBars: boolean;
}

const barOf = (row: CleanUpRow, scale: number) => (gbOf(row) > 0 ? Math.max(LEAST_BAR, gbOf(row) * scale) : 0);

function rowTile(row: CleanUpRow, scale: number, nameWidth: number): RowTile {
  const barWidth = barOf(row, scale);
  const drawn = barWidth || NO_BAR;
  return { kind: 'row', row, barWidth, width: 0, need: nameWidth + (row.server ? Math.max(STOP_QUESTION, drawn + STOP_PRESS) : drawn) + TILE_END };
}

function branchesTile(branches: readonly CleanUpBranch[], nameWidth: number, width: number): BranchesTile {
  let need = nameWidth + TILE_END;
  let count = 0;
  for (const { name } of branches) {
    const next = need + name.length * LETTER + AROUND_BRANCH;
    if (next + (count + 1 < branches.length ? MORE_BRANCHES : 0) > width && count > 0) break;
    need = next;
    count += 1;
  }
  const more = branches.length - count;
  return { kind: 'branches', shown: branches.slice(0, count), more, width: 0, need: more > 0 ? width : Math.min(width, need) };
}

/** Cut and not rounded: a line that is a hair too wide would break. */
const wholeHundredths = (width: number) => Math.floor(width * 100) / 100;

/** Each tile in the first line that has room for it. O(tiles × lines). */
function packed(tiles: readonly Tile[], width: number): Tile[][] {
  const lines: { tiles: Tile[]; taken: number }[] = [];
  for (const tile of tiles) {
    // Half a pixel is no reason for a line of its own.
    const line = lines.find(({ taken }) => taken + GAP + tile.need <= width + 0.5);
    if (line) {
      line.tiles.push(tile);
      line.taken += GAP + tile.need;
    } else lines.push({ tiles: [tile], taken: tile.need });
  }
  return lines.map((line) => {
    const share = (width - GAP * (line.tiles.length - 1)) / (line.taken - GAP * (line.tiles.length - 1));
    return line.tiles.map((tile) => ({ ...tile, width: wholeHundredths(tile.need * share) }));
  });
}

const evenWidth = (count: number, width: number) => wholeHundredths((width - GAP * (count - 1)) / count);

/** The merged worktrees on a page without bars, spread evenly, and the branches on a line of their own. */
function mergedWithoutBars({ merged, branches }: CleanUpRows, width: number, nameWidth: number): Tile[][] {
  const inALine = Math.max(1, Math.floor((width + GAP) / (nameWidth + NO_BAR + TILE_END + GAP)));
  const lines: Tile[][] = evenRows(merged, inALine).map((line) => line.map((row) => ({ ...rowTile(row, 0, nameWidth), width: evenWidth(line.length, width) })));
  return branches.length === 0 ? lines : [...lines, [{ ...branchesTile(branches, nameWidth, width), width }]];
}

/** The groups on one scale of pixels a GB, in the fewest lines a slightly shorter bar allows. O(steps × tiles × lines). */
function onOneScale(groups: { merged: readonly CleanUpRow[]; branches: readonly CleanUpBranch[]; cache: readonly CleanUpRow[]; kept: readonly CleanUpRow[] }, width: number, nameWidth: number) {
  const all = [...groups.merged, ...groups.cache, ...groups.kept];
  const largest = Math.min(...all.map((row) => (gbOf(row) > 0 ? (width - nameWidth - TILE_END - (row.server ? STOP_PRESS : 0)) / gbOf(row) : Infinity)));
  const full = Number.isFinite(largest) ? largest : 0;
  const at = (scale: number) => {
    const tiles = (rows: readonly CleanUpRow[]) => rows.map((row) => rowTile(row, scale, nameWidth));
    return {
      merged: packed([...tiles(groups.merged), ...(groups.branches.length > 0 ? [branchesTile(groups.branches, nameWidth, width)] : [])], width),
      cache: packed(tiles(groups.cache), width),
      keptRows: packed(tiles(groups.kept), width),
    };
  };
  const count = (lines: ReturnType<typeof at>) => lines.merged.length + lines.cache.length + lines.keptRows.length;
  let best = at(full);
  for (let hundredths = 99; hundredths >= LEAST_SCALE * 100; hundredths -= 1) {
    const next = at((full * hundredths) / 100);
    if (count(next) < count(best)) best = next;
  }
  return best;
}

interface Counted {
  rows: number;
  keptLines: number;
  groups: number;
  isMeasuring: boolean;
}

/** Every part grows from its least to its most by one share of the height there is to spare. */
function heightsOf({ rows, keptLines, groups, isMeasuring }: Counted, height: number) {
  const least = FIXED + 48 + rows * 60 + keptLines * 60 + groups * HEADING + (groups - 1) * 16 - groups * GAP + OVER_THE_RULE;
  const mostKept = isMeasuring ? 80 : 40;
  const range = 32 + rows * 80 + keptLines * mostKept + (groups - 1) * 12;
  const share = Math.min(1, Math.max(0, (height - least) / range));
  // Past their most every tile takes as much of what is left, so that no empty band stays under the last.
  const more = Math.floor(Math.max(0, height - least - range) / Math.max(1, rows + keptLines));
  return {
    diskHeight: Math.round(48 + 32 * share),
    rowHeight: Math.round(56 + 80 * share) + more,
    keptHeight: Math.round(56 + mostKept * share) + more,
    groupGap: Math.round(16 + 12 * share),
  };
}

/** Where everything stands on a sheet of `width` by `height`. */
export function cleanUpLayoutOf(rows: CleanUpRows, { width, height, isMeasuring, isUnfolded }: { width: number; height: number; isMeasuring: boolean; isUnfolded: boolean }): CleanUpLayout {
  const nameWidth = width < NARROW_CONTENT ? 176 : 208;
  const inALine = Math.max(1, Math.min(MOST_KEPT_IN_A_LINE, Math.floor((width + GAP) / (LEAST_KEPT_WIDTH + GAP))));
  const canNothingGo = rows.merged.length + rows.branches.length + rows.cache.length === 0;
  const drawn = [...rows.merged, ...rows.cache, ...(canNothingGo ? rows.kept : [])];
  const isWithoutBars = !isMeasuring && drawn.every((row) => gbOf(row) === 0);
  const areKeptRows = canNothingGo && !isMeasuring && !isWithoutBars;
  const lines = isWithoutBars ? { merged: mergedWithoutBars(rows, width, nameWidth), cache: [], keptRows: [] } : onOneScale({ ...rows, kept: areKeptRows ? [...rows.kept].sort(byBytes) : [] }, width, nameWidth);
  const rowLines = lines.merged.length + lines.cache.length + lines.keptRows.length;
  const goingGroups = Number(lines.merged.length > 0) + Number(lines.cache.length > 0);
  const heights = (keptLines: number) => {
    const filled = heightsOf({ rows: rowLines, keptLines, groups: Math.max(1, goingGroups + Number(keptLines > 0 || areKeptRows)), isMeasuring }, height);
    return isWithoutBars ? { ...filled, rowHeight: ROW_WITHOUT_BARS, keptHeight: ROW_WITHOUT_BARS } : filled;
  };
  const tiles = areKeptRows ? [] : rows.kept;
  const mostInALine = isMeasuring && tiles.length <= MOST_WHILE_FEW.tiles ? Math.min(inALine, MOST_WHILE_FEW.inALine) : inALine;
  const whole = evenRows(tiles, mostInALine);
  const canUnfold = !isMeasuring && !isWithoutBars && whole.length > 1 && heights(whole.length).rowHeight < EASY_ROW;
  const first = tiles.slice(0, inALine - 1);
  const keptLines: (CleanUpRow | 'toggle')[][] = !canUnfold ? whole : isUnfolded ? evenRows<CleanUpRow | 'toggle'>([...tiles, 'toggle'], inALine) : [[...first, 'toggle']];
  const { rowHeight, ...rest } = heights(keptLines.length);
  return {
    ...rest, nameWidth, rowHeight,
    merged: lines.merged.flat(),
    cache: lines.cache.flat(),
    keptRows: lines.keptRows.flat(),
    kept: keptLines.flatMap((line) => line.map((of) => ({ of, width: evenWidth(line.length, width) }))),
    barHeight: Math.min(MOST_BAR, Math.round(rowHeight / 4) * 2),
    keptBehind: tiles.length - first.length,
    isWithoutBars,
  };
}
