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
/** How far a row leans toward its travel at mid-flight, so two rows crossing read as passing. */
const LEAN_MAX_PX = 12;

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
  /** Signed lean in px at mid-flight: up leans left, down leans right. */
  leanPx: number;
  writeAt: number;
  moveAt: number;
  landAt: number;
}

export interface HarnessScene extends PreviewTimeline {
  heightPx: number;
  rows: HarnessRow[];
  lanes: { lane: HarnessLane; top: number; count: number; nameAt: number; lineAt: number }[];
  head: { fromY: number; toY: number };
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
 * it passes. Assemble: lane by lane in run order, a `--motion-settle` apart, each row travels on
 * `SPRING.surface` to its lane, one stagger after the row before it in that lane; a lane is named as
 * its first row arrives and its line draws once its last row has landed. Rest: still.
 */
export function harnessScene(): HarnessScene {
  const inLane = (lane: HarnessLane) => RUN_ORDER.filter(path => HARNESS_FILES.find(file => file.path === path)!.lane === lane);
  const stacked = stackLanes(HARNESS_LANES, lane => inLane(lane).length);
  const last = HARNESS_FILES.length - 1;
  const firstMove = BEAT.expressive + BEAT.fast;
  const surface = PREVIEW_SPRING.surface;
  const rows = HARNESS_FILES.map((file, index): HarnessRow => {
    const listY = LANE_PAD_TOP_PX + index * LANE_ROW_PX;
    const laneY = stacked.tops[file.lane] + LANE_PAD_TOP_PX + inLane(file.lane).indexOf(file.path) * LANE_ROW_PX;
    const travel = laneY - listY;
    // A lane's rows leave together and keep their order, so only rows bound for other lanes cross.
    const moveAt = firstMove + HARNESS_LANES.indexOf(file.lane) * BEAT.settle + inLane(file.lane).indexOf(file.path) * BEAT.stagger;
    return {
      ...file,
      listY,
      laneY,
      leanPx: Math.sign(travel) * Math.min(LEAN_MAX_PX, Math.abs(travel) / 4),
      writeAt: headReaches(index, last),
      moveAt,
      landAt: moveAt + surface.landMs,
    };
  });
  const lanes = HARNESS_LANES.map(lane => {
    const mine = rows.filter(row => row.lane === lane);
    return {
      lane,
      top: stacked.tops[lane],
      count: mine.length,
      // A lane is named as its first row reaches it, so no name stands beside rows that are not its own.
      nameAt: Math.min(...mine.map(row => row.landAt)) - BEAT.settle / 2,
      lineAt: Math.max(...mine.map(row => row.landAt)) - BEAT.fast,
    };
  });
  const scanHeight = LANE_PAD_TOP_PX + HARNESS_FILES.length * LANE_ROW_PX + LANE_PAD_BOTTOM_PX;
  const end = Math.max(
    ...rows.map(row => row.moveAt + surface.durationMs),
    ...rows.map(row => row.landAt + BEAT.settle),
    ...lanes.map(lane => lane.lineAt + BEAT.slow),
  );
  return {
    heightPx: Math.max(scanHeight, stacked.heightPx),
    rows,
    lanes,
    head: { fromY: LANE_PAD_TOP_PX + 4, toY: LANE_PAD_TOP_PX + last * LANE_ROW_PX + 4 },
    end,
    // The rows leave their lanes, are written back into the list over one `--motion-base`, then sort again.
    replayShift: BEAT.fast + BEAT.base - firstMove,
  };
}

/** The one scene every render reads; it depends on nothing but the tokens. */
export const HARNESS_SCENE = harnessScene();
