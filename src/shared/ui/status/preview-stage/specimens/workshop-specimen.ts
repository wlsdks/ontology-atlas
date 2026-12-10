import { BEAT, PREVIEW_SPRING, type PreviewTimeline } from '../preview-clock';
import { LANE_PAD_TOP_PX, LANE_ROW_PX, stackLanes } from './harness-specimen';

export type WorktreeState = 'working' | 'waiting' | 'done';

/** The sample repository's worktrees, most recent first, with the files each agent has changed. */
export const WORKTREES: readonly {
  branch: string;
  state: WorktreeState;
  /** Minutes in that state. */
  minutes: number;
  files: readonly { path: string; added: number; removed: number }[];
}[] = [
  { branch: 'checkout-retry', state: 'working', minutes: 12, files: [{ path: 'src/checkout/retry.ts', added: 42, removed: 6 }, { path: 'src/checkout/retry.test.ts', added: 88, removed: 0 }] },
  { branch: 'stock-sync', state: 'waiting', minutes: 3, files: [{ path: 'src/catalog/sync.ts', added: 12, removed: 30 }] },
  { branch: 'main', state: 'done', minutes: 60, files: [{ path: 'docs/ontology/domains/order.md', added: 4, removed: 1 }] },
];

export interface WorkshopScene extends PreviewTimeline {
  heightPx: number;
  lanes: {
    branch: string;
    top: number;
    lineAt: number;
    nameAt: number;
    files: { path: string; added: number; removed: number; y: number; writeAt: number }[];
  }[];
}

/**
 * The Workshop plate as data. Arrive: each worktree's line draws, most recent first, half a
 * `--motion-slow` apart, and its branch and state settle in. Assemble: each agent's changed files
 * write in left to right, in the order the worktree lists them. Rest: still; the live screen's poll
 * never replays it.
 */
export function workshopScene(): WorkshopScene {
  const stacked = stackLanes(WORKTREES.map(tree => tree.branch), branch => WORKTREES.find(tree => tree.branch === branch)!.files.length);
  const lanes = WORKTREES.map((tree, index) => {
    const lineAt = index * BEAT.slow * 0.5;
    const top = stacked.tops[tree.branch];
    return {
      branch: tree.branch,
      top,
      lineAt,
      nameAt: lineAt + BEAT.fast,
      files: tree.files.map((file, row) => ({
        ...file,
        y: top + LANE_PAD_TOP_PX + row * LANE_ROW_PX,
        writeAt: lineAt + BEAT.slow * 0.75 + row * 2 * BEAT.stagger,
      })),
    };
  });
  const writes = lanes.flatMap(lane => lane.files.map(file => file.writeAt));
  const assembleAt = Math.min(...writes);
  const end = Math.max(
    ...writes.map(at => at + BEAT.base + BEAT.settle),
    ...lanes.map(lane => lane.lineAt + BEAT.slow),
    ...lanes.map(lane => lane.nameAt + Math.max(BEAT.settle, PREVIEW_SPRING.control.durationMs)),
  );
  return { heightPx: stacked.heightPx, lanes, end, replayShift: BEAT.fast - assembleAt };
}

/** The one scene every render reads; it depends on nothing but the tokens. */
export const WORKSHOP_SCENE = workshopScene();
