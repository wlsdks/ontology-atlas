import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import type { ListedTalk } from '@/shared/contract/task-asks';

import type { AcpSessionSummary } from '../session-summaries';
import type { TalksHere } from './talk-contract';

/**
 * Those that stand open somewhere in this page: each is offered to nobody else. By their ids and by their terminals:
 * one that was cleared in its terminal has another id, which its panel hears of only later.
 */
export function createOpenTalks() {
  const open = new Set<string>();
  return {
    isOpen: (id: string) => open.has(id),
    hold: (id: string) => void open.add(id),
    leave: (id: string) => void open.delete(id),
    /** For tests, whose stand-ins name their terminals alike: one that ended stays noted. */
    reset: () => open.clear(),
  };
}

export const openTalks = createOpenTalks();

const jobOf = ({ panel }: ListedTalk) => (panel.kind === 'of-a-job' ? panel.job : null);

/** The list names no program while all of it is Claude Code's. */
const programOf = (talk: ListedTalk & { program?: TalkProgramId }): TalkProgramId => talk.program ?? 'claude-code';

/** Without those of another program, which this panel's could not go on with, and of other jobs, which only their own panel takes up. */
export const forPanelOf = (program: TalkProgramId, job: string | null, { talks, isWhole }: TalksHere): TalksHere => ({
  talks: talks.filter((talk) => programOf(talk) === program && (jobOf(talk) === null || jobOf(talk) === job)), isWhole,
});

/** Those whose agent runs in the folder while no panel of this page has them open: nobody hears or ends them. */
export const unseenOf = ({ talks }: TalksHere, taken: string | null, isOpen: (idOrTerminal: string) => boolean): (ListedTalk & { terminal: string })[] =>
  talks.filter((talk): talk is ListedTalk & { terminal: string } => talk.runs && talk.terminal !== null && talk.id !== taken && !isOpen(talk.id) && !isOpen(talk.terminal));

/**
 * The conversation a panel shows by itself: one whose agent runs, before one that is only the latest. One of a job is taken up by that job alone, and one that cannot go on
 * is only ever picked.
 */
export function latestOf({ talks }: TalksHere, job: string | null, isOpen: (id: string) => boolean): string | null {
  const mine = talks.filter((talk) => talk.goesOn === 'may-go-on' && jobOf(talk) === job && !isOpen(talk.id));
  return (mine.find(({ runs }) => runs) ?? mine[0])?.id ?? null;
}

export const summariesOf = ({ talks }: TalksHere, folder: string): AcpSessionSummary[] =>
  talks.map(({ id, words, lastAt, goesOn }) => ({ sessionId: id, cwd: folder, title: words || null, updatedAt: lastAt, ...(goesOn === 'may-go-on' ? {} : { cannotGoOn: goesOn }) }));
