import { useEffect, useMemo } from 'react';

import type { AskedMap, TicketOpenOutput, TicketsListOutput } from '@/shared/contract/tickets';
import { useLiveFact } from '@/shared/lib/live-fact/use-live-fact';
import type { LiveFact } from '@/shared/lib/live-fact/live-facts';

import { createStampedRead, type Stamp } from './stamped-read';
import { readTicket, readTickets, readTicketsStamp } from './tauri-tickets';

/** As often as Work looks at what its agents do. */
const LOOK_MS = 1_500;
/** What Git and the agents do moves no ticket, so an answer stands only this long. */
const BEAT_MS = 10_000;
/** While the agent of the opened ticket works, so its files are seen to change; a read of one worktree takes about 0.2 s. */
const BEAT_AT_WORK_MS = 3_000;

/** Of a clock nobody can set back. */
const nowMs = () => performance.now();

async function stampOf(repository: string): Promise<Stamp> {
  const reply = await readTicketsStamp(repository);
  return reply.kind === 'ok' ? { kind: 'known', stamp: reply.value.stamp } : { kind: 'unknown' };
}

/**
 * Asks a stamped read at the pace of a live fact: while the calling screen and the window are shown, keeping
 * the last answer beside a failure. Coming back to the window reads whatever the stamp says, since a ticket
 * edited in place moves none.
 */
function useStampedFact<Answer>(name: string | null, repository: string | null, read: (repository: string, before: Answer | null) => Promise<Answer>, beatMs = BEAT_MS): LiveFact<Answer> {
  const stamped = useMemo(
    () => (repository === null ? null : createStampedRead<Answer>({ readStamp: () => stampOf(repository), read: (before) => read(repository, before), beatMs, now: nowMs })),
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

/** One ticket of a repository with all that is written in it, kept current in the same way, and sooner while `isAtWork`. */
export function useOpenTicket(repository: string | null, number: string | null, map: AskedMap | null, { attempt = 0, isAtWork = false }: { attempt?: number; isAtWork?: boolean } = {}): LiveFact<TicketOpenOutput> {
  const steadyMap = useSteadyMap(map);
  const read = useMemo(
    () => async (at: string) => {
      const reply = await readTicket(at, number!, steadyMap);
      if (reply.kind === 'failed') throw new Error(reply.failure.code);
      return reply.value;
    },
    [number, steadyMap],
  );
  return useStampedFact(number === null ? null : `ticket ${number} ${attempt}`, repository, read, isAtWork ? BEAT_AT_WORK_MS : BEAT_MS);
}
