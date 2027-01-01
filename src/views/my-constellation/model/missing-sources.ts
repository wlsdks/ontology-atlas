import type { CommitGap, SessionGap, WorkYear } from '@/shared/contract/agent-harness';

/** Why something is not counted, one line each; `door` is the press that may count it. */
export type MissingLine = { words: `commits.${CommitGap | 'no-person-elsewhere'}` | `sessions.${SessionGap | 'never-on'}`; door: 'improve' | 'retry' | 'git' | null };

const COMMIT_GAPS: readonly CommitGap[] = ['no-repository', 'no-person', 'code-unreached', 'unreadable', 'too-slow', 'history-cut'];
/** A switch that is off explains a check that never ran, so it is said first. */
const SESSION_GAPS: readonly SessionGap[] = ['unsupported', 'checks-off', 'never-checked', 'newer-atlas', 'code-unreached', 'unreadable'];

const DOORS: Partial<Record<CommitGap | SessionGap, MissingLine['door']>> = { 'checks-off': 'improve', 'never-checked': 'improve', 'too-slow': 'retry', unreadable: 'retry' };

/** One line for the commits and one for the conversations, the reason that explains most first; a folder neither reaches is said once. Git's screen can set a name only for the repository it shows. */
export function missingLinesOf({ commitGaps, sessionGaps }: Pick<WorkYear, 'commitGaps' | 'sessionGaps'>, isShownInGit: boolean): MissingLine[] {
  const commits = COMMIT_GAPS.find((gap) => commitGaps.includes(gap));
  const sessions = SESSION_GAPS.find((gap) => sessionGaps.includes(gap) && !(gap === 'code-unreached' && commits === gap));
  const neverOn = sessions === 'checks-off' && sessionGaps.includes('never-checked');
  return [
    ...(commits === 'no-person'
      ? [isShownInGit ? { words: 'commits.no-person' as const, door: 'git' as const } : { words: 'commits.no-person-elsewhere' as const, door: null }]
      : commits ? [{ words: `commits.${commits}` as const, door: DOORS[commits] ?? null }] : []),
    ...(sessions ? [{ words: `sessions.${neverOn ? 'never-on' : sessions}` as const, door: DOORS[sessions] ?? null }] : []),
  ];
}
