import { easeMotion } from '@/shared/motion/ease';
import { BEAT, PREVIEW_SPRING, type PreviewTimeline } from '../preview-clock';

export type HarnessLane = 'context' | 'guardrails' | 'verification';
export type HarnessKind = 'guide' | 'rule' | 'skill' | 'permissions' | 'blockHook' | 'gitHook' | 'ci' | 'script';

export const HARNESS_LANES: readonly HarnessLane[] = ['context', 'guardrails', 'verification'];

/** The sample repository's harness files in byte order, as a folder walk returns them. */
export const HARNESS_FILES: readonly { path: string; lane: HarnessLane; kind: HarnessKind }[] = [
  { path: '.claude/hooks/guard-push.sh', lane: 'guardrails', kind: 'blockHook' },
  { path: '.claude/rules/design.md', lane: 'context', kind: 'rule' },
  { path: '.claude/rules/git.md', lane: 'context', kind: 'rule' },
  { path: '.claude/settings.json', lane: 'guardrails', kind: 'permissions' },
  { path: '.claude/skills/review/SKILL.md', lane: 'context', kind: 'skill' },
  { path: '.githooks/pre-push', lane: 'verification', kind: 'gitHook' },
  { path: '.github/workflows/ci.yml', lane: 'verification', kind: 'ci' },
  { path: 'AGENTS.md', lane: 'context', kind: 'guide' },
  { path: 'scripts/check-docs.mjs', lane: 'verification', kind: 'script' },
];

/** The order an agent meets them: what it reads first, what stops it, what checks it after. */
const RUN_ORDER: readonly string[] = [
  'AGENTS.md',
  '.claude/rules/design.md',
  '.claude/rules/git.md',
  '.claude/skills/review/SKILL.md',
  '.claude/settings.json',
  '.claude/hooks/guard-push.sh',
  '.githooks/pre-push',
  '.github/workflows/ci.yml',
  'scripts/check-docs.mjs',
];

export const LANE_ROW_PX = 22;
export const LANE_PAD_TOP_PX = 14;
const LANE_PAD_BOTTOM_PX = 12;
const LANE_MIN_PX = 40;
/** The closest two visible paths may come: a row less a little, so lines never touch. */
export const TEXT_CLEARANCE_PX = LANE_ROW_PX - 4;

/** Lanes stacked top to bottom: each a line at `top`, its rows from `top + LANE_PAD_TOP_PX`. */
export function stackLanes<T extends string>(lanes: readonly T[], rowsIn: (lane: T) => number): { tops: Record<T, number>; heightPx: number } {
  const tops = {} as Record<T, number>;
  let y = 0;
  for (const lane of lanes) {
    tops[lane] = y;
    y += LANE_PAD_TOP_PX + Math.max(rowsIn(lane) * LANE_ROW_PX, LANE_MIN_PX) + LANE_PAD_BOTTOM_PX;
  }
  return { tops, heightPx: y };
}

export interface HarnessRow {
  path: string;
  lane: HarnessLane;
  kind: HarnessKind;
  /** Where the folder walk lists it (the arrive beat) and where it rests in its lane, from the plate's top. */
  listY: number;
  laneY: number;
  /** Whether its lane slot differs from its list slot; only such a row is carried by a bar. */
  moves: boolean;
  writeAt: number;
  /** When it reads as in its lane: a carried row's text writes back in then; a still row's is already there. */
  landAt: number;
  /** When its bar starts to travel (a carried row only). */
  moveAt: number;
}

export interface HarnessScene extends PreviewTimeline {
  heightPx: number;
  rows: HarnessRow[];
  lanes: { lane: HarnessLane; top: number; count: number; nameAt: number; lineAt: number }[];
  head: { fromY: number; toY: number };
  /** When every carried row's text fades and its bar appears, all in the same frame. */
  liftAt: number;
}

/** The moment the read head, walking the list on `--motion-ease` over `--motion-expressive`, reaches row `index`. */
function headReaches(index: number, last: number): number {
  if (last === 0) return 0;
  const target = index / last;
  let lo = 0;
  let hi = BEAT.expressive;
  for (let i = 0; i < 30; i += 1) {
    const mid = (lo + hi) / 2;
    if (easeMotion(mid / BEAT.expressive) < target) lo = mid;
    else hi = mid;
  }
  return hi;
}

/**
 * The Harness plate as data. Arrive: a read head walks the folder's list once, writing each path as
 * it passes. Assemble: every row whose lane slot differs lifts at once (its text fades, a bar of its
 * width takes its place), so each destination is vacant; the bars travel to their lanes on
 * `SPRING.surface` in run order, a `STAGGER` apart, and each path writes back in as its bar lands.
 * Text never passes through text. A lane is named before its first row lands and its line draws
 * once its last row has landed. Rest: still.
 */
export function harnessScene(): HarnessScene {
  const inLane = (lane: HarnessLane) => RUN_ORDER.filter(path => HARNESS_FILES.find(file => file.path === path)!.lane === lane);
  const stacked = stackLanes(HARNESS_LANES, lane => inLane(lane).length);
  const last = HARNESS_FILES.length - 1;
  const surface = PREVIEW_SPRING.surface;
  // The lift waits for the walk's last path to finish writing in.
  const liftAt = headReaches(last, last) + BEAT.base;
  const sortAt = liftAt + BEAT.fast;
  const placed = HARNESS_FILES.map((file, index) => {
    const listY = LANE_PAD_TOP_PX + index * LANE_ROW_PX;
    const laneY = stacked.tops[file.lane] + LANE_PAD_TOP_PX + inLane(file.lane).indexOf(file.path) * LANE_ROW_PX;
    return { ...file, listY, laneY, moves: listY !== laneY, writeAt: headReaches(index, last) };
  });
  const carried = RUN_ORDER.filter(path => placed.find(row => row.path === path)!.moves);
  const rows = placed.map((row): HarnessRow => {
    if (!row.moves) return { ...row, moveAt: sortAt, landAt: sortAt };
    const moveAt = sortAt + carried.indexOf(row.path) * BEAT.stagger;
    return { ...row, moveAt, landAt: moveAt + surface.landMs };
  });
  const lanes = HARNESS_LANES.map(lane => {
    const mine = rows.filter(row => row.lane === lane);
    return {
      lane,
      top: stacked.tops[lane],
      count: mine.length,
      nameAt: Math.min(...mine.map(row => row.landAt)) - BEAT.settle / 2,
      lineAt: Math.max(...mine.map(row => row.landAt)) - BEAT.fast,
    };
  });
  const scanHeight = LANE_PAD_TOP_PX + HARNESS_FILES.length * LANE_ROW_PX + LANE_PAD_BOTTOM_PX;
  const end = Math.max(
    ...rows.filter(row => row.moves).map(row => row.moveAt + surface.durationMs),
    ...rows.map(row => row.landAt + BEAT.settle),
    ...lanes.map(lane => lane.lineAt + BEAT.slow),
  );
  return {
    heightPx: Math.max(scanHeight, stacked.heightPx),
    rows,
    lanes,
    head: { fromY: LANE_PAD_TOP_PX + 4, toY: LANE_PAD_TOP_PX + last * LANE_ROW_PX + 4 },
    liftAt,
    end,
  };
}

/**
 * Each path's text where it shows at `t`, and whether it shows: a still row from its write on; a
 * carried row in the list until its lift has faded it (`--motion-fast`), then in its lane from its
 * landing. The specimen draws exactly these windows, so a test can hold the text apart.
 */
export function harnessTextsAt(scene: HarnessScene, t: number): { path: string; y: number }[] {
  return scene.rows.flatMap(row => {
    if (!row.moves) return t > row.writeAt ? [{ path: row.path, y: row.laneY }] : [];
    const texts: { path: string; y: number }[] = [];
    if (t > row.writeAt && t < scene.liftAt + BEAT.fast) texts.push({ path: row.path, y: row.listY });
    if (t > row.landAt) texts.push({ path: row.path, y: row.laneY });
    return texts;
  });
}

/** The one scene every render reads; it depends on nothing but the tokens. */
export const HARNESS_SCENE = harnessScene();
