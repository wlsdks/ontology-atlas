import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';
import type { ListedTalk } from '@/shared/contract/task-asks';

import type { TalkSessionSummary } from '../session-summaries';
import type { TalksHere } from './talk-contract';

/** Why a conversation stays in the panel that has it: nobody can tell whether its agent left something running, or another one works in its folder. */
export type WhyKept = 'at-work' | 'folder-held' | 'not-known';
/** `isWanted` is no longer so once the person picked another one meanwhile. */
export type LetsGo = (isWanted: () => boolean) => Promise<WhyKept | null>;

export const NOTICE_OF_KEPT = {
  'at-work': 'talk-at-work-elsewhere', 'folder-held': 'talk-folder-held', 'not-known': 'talk-left-not-known',
} as const satisfies Record<WhyKept, string>;

/**
 * Those that stand open somewhere in this page: each is offered to nobody else. By their ids and by their terminals:
 * one that was cleared in its terminal has another id, which its panel hears of only later.
 */
export function createOpenTalks() {
  const open = new Map<string, LetsGo>();
  const keeps: LetsGo = () => Promise.resolve('at-work');
  return {
    isOpen: (id: string) => open.has(id),
    /** `letsGo` is asked when the person picks it in another panel, and says why where it stays. */
    hold: (id: string, letsGo: LetsGo = keeps) => void open.set(id, letsGo),
    /** `null` where it is free to be opened, after whoever had it was asked. */
    letGo: async (id: string, isWanted: () => boolean = () => true): Promise<WhyKept | null> => {
      const letsGo = open.get(id);
      return letsGo ? letsGo(isWanted).catch(() => 'not-known' as const) : null;
    },
    leave: (id: string) => void open.delete(id),
    /** For tests, whose stand-ins name their terminals alike: one that ended stays noted. */
    reset: () => open.clear(),
  };
}

export const openTalks = createOpenTalks();

const jobOf = ({ panel }: ListedTalk) => (panel.kind === 'of-a-job' ? panel.job : null);

/** Without those of another program, which this panel's could not go on with, and of other jobs, which only their own panel takes up. */
export const forPanelOf = (program: TalkProgramId, job: string | null, { talks, isWhole }: TalksHere): TalksHere => ({
  talks: talks.filter((talk) => talk.program === program && (jobOf(talk) === null || jobOf(talk) === job)), isWhole,
});

/** Those a person can pick from this panel: its own, and of every other agent those that belong to no job. */
export const listedIn = (program: TalkProgramId, job: string | null, { talks, isWhole }: TalksHere): TalksHere => ({
  talks: talks.filter((talk) => jobOf(talk) === null || (talk.program === program && jobOf(talk) === job)), isWhole,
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

export const summariesOf = ({ talks }: TalksHere, folder: string): TalkSessionSummary[] =>
  talks.map(({ id, program, words, lastAt, goesOn }) => ({ sessionId: id, program, cwd: folder, title: words || null, updatedAt: lastAt, ...(goesOn === 'may-go-on' ? {} : { cannotGoOn: goesOn }) }));
