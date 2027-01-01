import { useCallback, useMemo, useState } from 'react';

import type { TicketsOverTimeOutput, TicketsUnread } from '@/shared/contract/tickets';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { createLastInTurn } from './last-in-turn';
import { readTicketsOverTime } from './tauri-tickets';
import { useAskedWhileShown } from './use-asked-while-shown';
import { LOOK_MS } from './use-tickets';
import { AFTER_A_FAILURE_MS } from './use-tickets-outside-scope';

export type OverTimeTold = Extract<TicketsOverTimeOutput, { kind: 'told' }>;

/** At most 300 tickets, the newest that ended up to `untilAt`, or the newest of all where that is `null`. */
export interface PageOfTickets {
  untilAt: string | null;
  told: OverTimeTold;
  toldAtMs: number;
}

export interface TicketsOverTime {
  /** The newest first. They stay while the next answer is on its way. */
  pages: readonly PageOfTickets[];
  /** Why there is none. */
  unread: TicketsUnread | null;
  /** The last question failed, and what stands is from before it. */
  isStale: boolean;
  askAgain: () => void;
  /** Asks for the page before the oldest one; nothing where there is none, or where it is asked for already. */
  readOlder: () => void;
}

interface OverTimeAsked {
  /** Where the newest page begins; `null` is now. */
  untilAt: string | null;
  /** Of the strip of days; empty where there is none. */
  dayStarts: readonly string[];
  stamp: string;
}

const NO_PAGE: readonly PageOfTickets[] = [];

/** All that Git is asked about the tickets of an answer is in it. */
export const isSettled = ({ reading, isStillReading, isGitUnread, tickets }: OverTimeTold): boolean => reading === 0 && !isStillReading && !isGitUnread && tickets.every(({ lines }) => lines.kind !== 'reading');

const oldestEnd = ({ told }: PageOfTickets): string | null => told.tickets.findLast(({ endedAt }) => endedAt !== null)?.endedAt ?? null;

/** Where the page after `last` begins: at its oldest end, or at now where none of its tickets has ended. */
const olderThan = (last: PageOfTickets, known: PageOfTickets | undefined): string => oldestEnd(last) ?? known?.untilAt ?? new Date(last.toldAtMs).toISOString();

/** The tickets of a repository in time. The newest page is asked for again with every other `stamp`, and each while Git is still asked about its tickets. */
export function useTicketsOverTime(repositoryPath: string, { untilAt, dayStarts, stamp }: OverTimeAsked): TicketsOverTime {
  const key = `tickets:over-time:${repositoryPath}:${untilAt ?? 'now'}`;
  const [pages, setPages] = useArrivalMemory<readonly PageOfTickets[]>(key, NO_PAGE);
  const [now, setNow] = useState<{ key: string; unread: TicketsUnread | null }>({ key, unread: null });
  const [wish, setWish] = useState({ key, pages: Math.max(1, pages.length) });
  const wanted = wish.key === key ? wish.pages : Math.max(1, pages.length);
  const [presses, setPresses] = useState(0);
  const [inTurn] = useState(createLastInTurn);
  const shown = useLatestRef({ key, pages });

  const ask = useCallback(async (): Promise<number | null> => {
    /** The pages as they are told now, as far as they are; a page that cannot be read leaves those before it. */
    const answer = await inTurn(async () => {
      const before = shown.current.pages;
      const pages: PageOfTickets[] = [];
      for (let at = 0; at < wanted; at += 1) {
        const known = before[at];
        const last = pages.at(-1);
        const from = last ? olderThan(last, known) : untilAt;
        if (last && (!last.told.hasOlder || from === last.untilAt)) break;
        if (last && known && known.untilAt === from && isSettled(known.told)) {
          pages.push(known);
          continue;
        }
        const reply = await readTicketsOverTime({ repositoryPath, untilAt: from, dayStarts: last ? [] : [...dayStarts] });
        const unread = reply.kind === 'failed' ? 'unreadable' : reply.value.kind === 'unread' ? reply.value.why : null;
        if (reply.kind === 'failed' || reply.value.kind === 'unread') return { pages: last ? [...pages, ...before.slice(at)] : null, unread };
        pages.push({ untilAt: from, told: reply.value, toldAtMs: Date.now() });
      }
      return { pages, unread: null };
    }).catch(() => 'overtaken' as const);
    if (answer === 'overtaken' || shown.current.key !== key) return null;
    if (answer.pages) setPages(answer.pages);
    else if (answer.unread !== 'unreadable') setPages(NO_PAGE);
    setNow({ key, unread: answer.unread });
    if (answer.unread !== null) return answer.unread === 'unreadable' ? AFTER_A_FAILURE_MS : null;
    const open = answer.pages?.filter(({ told }) => !isSettled(told)) ?? [];
    if (open.length === 0) return null;
    return open.every(({ told }) => told.isGitUnread) ? AFTER_A_FAILURE_MS : LOOK_MS;
  }, [repositoryPath, key, untilAt, dayStarts, wanted, inTurn, shown, setPages]);
  useAskedWhileShown(ask, `${stamp} ${presses}`);

  const askAgain = useCallback(() => setPresses((times) => times + 1), []);
  const loaded = pages.length;
  const hasOlder = pages.at(-1)?.told.hasOlder ?? false;
  const readOlder = useCallback(() => {
    if (hasOlder && wanted === loaded) setWish({ key, pages: loaded + 1 });
  }, [hasOlder, wanted, loaded, key]);
  const unread = now.key === key ? now.unread : null;
  return useMemo(() => ({ pages, unread: loaded === 0 ? unread : null, isStale: loaded > 0 && unread !== null, askAgain, readOlder }), [pages, loaded, unread, askAgain, readOlder]);
}
