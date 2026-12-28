import type { CommitGap, SessionGap, WorkYear } from '@/shared/contract/agent-harness';

/** Why something is not counted, one line each; `improve` lines open the switch that would count it. */
export type MissingLine = { words: `commits.${CommitGap}` | `sessions.${SessionGap}`; opensImprove: boolean };

const COMMIT_GAPS: readonly CommitGap[] = ['no-repository', 'no-person', 'code-unreached', 'unreadable', 'too-slow', 'history-cut'];
/** A switch that is off explains a check that never ran, so it is said first. */
const SESSION_GAPS: readonly SessionGap[] = ['unsupported', 'checks-off', 'never-checked', 'newer-atlas', 'code-unreached', 'unreadable'];

/** One line for the commits and one for the conversations, the reason that explains most first; a folder neither reaches is said once. */
export function missingLinesOf({ commitGaps, sessionGaps }: Pick<WorkYear, 'commitGaps' | 'sessionGaps'>): MissingLine[] {
  const commits = COMMIT_GAPS.find((gap) => commitGaps.includes(gap));
  const sessions = SESSION_GAPS.find((gap) => sessionGaps.includes(gap) && !(gap === 'code-unreached' && commits === gap));
  return [
    ...(commits ? [{ words: `commits.${commits}` as const, opensImprove: false }] : []),
    ...(sessions ? [{ words: `sessions.${sessions}` as const, opensImprove: sessions === 'checks-off' || sessions === 'never-checked' }] : []),
  ];
}
