import { useEffect, useMemo } from 'react';

import type { AskedMap, PartNamed, RowRead, TicketOpenOutput, TicketsListOutput } from '@/shared/contract/tickets';
import { useLiveFact } from '@/shared/lib/live-fact/use-live-fact';
import type { LiveFact } from '@/shared/lib/live-fact/live-facts';

import { createStampedRead } from './stamped-read';
import { readStampOf, readTicket, readTickets, readTicketsAbout } from './tauri-tickets';
import { createTicketsAbout, type TicketsAbout } from './tickets-about';

/** As often as Work looks at what its agents do. */
export const LOOK_MS = 1_500;
/** What Git and the agents do moves no ticket, so an answer stands only this long. */
const BEAT_MS = 10_000;
/** While the agent of the opened ticket works, so its files are seen to change; a read of one worktree takes about 0.2 s. */
const BEAT_AT_WORK_MS = 3_000;
const BEAT_LINE_AWAITED_MS = 1_500;
const MOST_AWAITED = 3;

/** Of a clock nobody can set back. */
const nowMs = () => performance.now();

/**
 * Asks a stamped read at the pace of a live fact: while the calling screen and the window are shown, keeping
 * the last answer beside a failure. Coming back to the window reads whatever the stamp says, since a ticket
 * edited in place moves none.
 */
function useStampedFact<Answer>(name: string | null, repository: string | null, read: (repository: string, before: Answer | null) => Promise<Answer>, beatMs: number | (() => number) = BEAT_MS): LiveFact<Answer> {
  const stamped = useMemo(
    () => (repository === null ? null : createStampedRead<Answer>({ readStamp: () => readStampOf(repository), read: (before) => read(repository, before), beatMs, now: nowMs })),
    [repository, read, beatMs],
  );
  useEffect(() => {
    if (!stamped) return undefined;
    const readNext = () => stamped.readNext();
    // Marked as the window hides, so the read that follows its return is already whole.
    document.addEventListener('visibilitychange', readNext);
    window.addEventListener('focus', readNext);
    return () => {
      document.removeEventListener('visibilitychange', readNext);
      window.removeEventListener('focus', readNext);
    };
  }, [stamped]);
  return useLiveFact(stamped && repository !== null && name !== null ? { name, repository, everyMs: LOOK_MS } : null, () => stamped!.look());
}

/** The same object while the folder, its revision and its look are the same. */
export function useSteadyMap(map: AskedMap | null): AskedMap | null {
  const { openId, revision, look } = map ?? { openId: null, revision: 0, look: 0 };
  return useMemo(() => (openId === null ? null : { openId, revision, look }), [openId, revision, look]);
}

/** The tickets of a repository, kept current while the screen shows them; `null` asks nothing. A new `attempt` starts from nothing, at once. */
export function useTickets(repository: string | null, map: AskedMap | null, attempt = 0): LiveFact<TicketsListOutput> {
  const steadyMap = useSteadyMap(map);
  const read = useMemo(
    () => async (at: string, before: TicketsListOutput | null) => {
      const reply = await readTickets(at, steadyMap);
      if (reply.kind === 'failed') throw new Error(reply.failure.code);
      // A folder that could be read a moment ago and cannot now is no reason to take the tickets away.
      if (reply.value.kind === 'unread' && reply.value.why === 'unreadable' && before?.kind === 'read') throw new Error(reply.value.why);
      return reply.value;
    },
    [steadyMap],
  );
  return useStampedFact(`tickets ${attempt}`, repository, read);
}

/** The line it settles may still be read, and the page shows it as soon as it is there. One that does not come is no reason to go on so. */
function createLineAwaited() {
  let times = 0;
  return {
    sees: (opened: TicketOpenOutput) => {
      times = opened.kind === 'open' && opened.ticket.isLineAwaited ? times + 1 : 0;
    },
    beatMs: () => (times > 0 && times < MOST_AWAITED ? BEAT_LINE_AWAITED_MS : BEAT_MS),
  };
}

/** One ticket of a repository with all that is written in it, kept current in the same way, and sooner while `isAtWork`. */
export function useOpenTicket(repository: string | null, number: string | null, map: AskedMap | null, { attempt = 0, isAtWork = false }: { attempt?: number; isAtWork?: boolean } = {}): LiveFact<TicketOpenOutput> {
  const steadyMap = useSteadyMap(map);
  const { read, awaited } = useMemo(() => {
    const awaited = createLineAwaited();
    const read = async (at: string) => {
      const reply = await readTicket(at, number!, steadyMap);
      if (reply.kind === 'failed') throw new Error(reply.failure.code);
      awaited.sees(reply.value);
      return reply.value;
    };
    return { read, awaited };
  }, [number, steadyMap]);
  return useStampedFact(number === null ? null : `ticket ${number} ${attempt}`, repository, read, isAtWork ? BEAT_AT_WORK_MS : awaited.beatMs);
}

/** The newest tickets about a part of the code, at most fifty, kept current in the same way; `null` asks nothing. */
export function useTicketsOfPart(repository: string, part: PartNamed | null): LiveFact<readonly RowRead[]> {
  const steadyMap = useSteadyMap(part?.kind === 'concept' ? part.map : null);
  const [kind, name] = part === null ? [null, ''] : part.kind === 'concept' ? [part.kind, part.slug] : [part.kind, part.path];
  const read = useMemo(
    () => async (at: string) => {
      const reply = await readTicketsAbout(at, kind === 'concept' ? { kind, slug: name, map: steadyMap! } : { kind: 'folder', path: name });
      if (reply.kind === 'failed') throw new Error(reply.failure.code);
      if (reply.value.kind !== 'read') throw new Error(reply.value.kind);
      return reply.value.rows;
    },
    [kind, name, steadyMap],
  );
  return useStampedFact(kind === null ? null : `tickets of ${kind} ${name}`, repository, read);
}

/** A press is seldom sooner than this after a ticket was written elsewhere, and a look costs a listing of all of them. */
const COUNT_LOOK_MS = 5_000;
const ticketsAbout = createTicketsAbout();

/** How many tickets are about a concept; `null` until that is known. Nothing is read while `isShown` is false, and what was known stays. */
export function useTicketsAbout(repository: string | null, concept: string, map: AskedMap | null, isShown: boolean): TicketsAbout | null {
  const steadyMap = useSteadyMap(map);
  const isAsked = isShown && repository !== null && steadyMap !== null;
  useEffect(() => {
    if (!isAsked) return undefined;
    window.addEventListener('focus', ticketsAbout.readNext);
    document.addEventListener('visibilitychange', ticketsAbout.readNext);
    return () => {
      window.removeEventListener('focus', ticketsAbout.readNext);
      document.removeEventListener('visibilitychange', ticketsAbout.readNext);
    };
  }, [isAsked]);
  const { value, hasFailed } = useLiveFact(
    isAsked ? { name: `count of tickets about ${concept}`, repository, everyMs: COUNT_LOOK_MS } : null,
    () => ticketsAbout.read(repository!, concept, steadyMap!),
  );
  if (repository === null) return null;
  return value ?? ticketsAbout.known(repository, concept) ?? (hasFailed ? { kind: 'not-counted' } : null);
}
