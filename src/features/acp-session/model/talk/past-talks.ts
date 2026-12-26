import type { ListedTalk } from '@/shared/contract/task-asks';

import type { AcpSessionSummary } from '../session-summaries';
import type { TalksHere } from './talk-contract';

/** Those that stand open somewhere in this page: each is offered to nobody else. */
export function createOpenTalks() {
  const open = new Set<string>();
  return {
    isOpen: (id: string) => open.has(id),
    hold: (id: string) => void open.add(id),
    leave: (id: string) => void open.delete(id),
  };
}

export const openTalks = createOpenTalks();

const jobOf = ({ panel }: ListedTalk) => (panel.kind === 'of-a-job' ? panel.job : null);

/** Without those of other jobs, which only their own panel takes up. */
export const forPanelOf = (job: string | null, { talks, isWhole }: TalksHere): TalksHere => ({
  talks: talks.filter((talk) => jobOf(talk) === null || jobOf(talk) === job), isWhole,
});

/**
 * The conversation a panel shows by itself. One of a job is taken up by that job alone, and one that cannot go on
 * is only ever picked.
 */
export function latestOf({ talks }: TalksHere, job: string | null, isOpen: (id: string) => boolean): string | null {
  return talks.find((talk) => talk.goesOn === 'may-go-on' && jobOf(talk) === job && !isOpen(talk.id))?.id ?? null;
}

export const summariesOf = ({ talks }: TalksHere, folder: string): AcpSessionSummary[] =>
  talks.map(({ id, words, lastAt, goesOn }) => ({ sessionId: id, cwd: folder, title: words || null, updatedAt: lastAt, ...(goesOn === 'may-go-on' ? {} : { cannotGoOn: goesOn }) }));
