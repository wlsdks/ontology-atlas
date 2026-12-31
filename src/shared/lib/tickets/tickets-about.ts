import type { AskedMap } from '@/shared/contract/tickets';

import { createLastInTurn } from './last-in-turn';
import { createStampedRead } from './stamped-read';
import { readStampOf, readTicketsAbout } from './tauri-tickets';

/** How many tickets are about a concept: their count, that nobody counted them to the end, or that none can be there. */
export type TicketsAbout = { kind: 'counted'; count: number } | { kind: 'not-counted' } | { kind: 'no-place' };

interface Kept {
  /** The map its reads name. */
  map: AskedMap;
  stamped: ReturnType<typeof createStampedRead<TicketsAbout | null>>;
  answer: TicketsAbout | null;
}

/** Concepts whose answer is kept for the way back to them. */
const MOST_KEPT = 200;

/**
 * The counts of tickets the map shows beside a concept. Each is read again only when the stamp of the tickets or the
 * map moved, or the window came back; concept after concept makes one read at a time, and the last one chosen is next.
 */
export function createTicketsAbout() {
  const kept = new Map<string, Kept>();
  const inTurn = createLastInTurn();
  const keyOf = (repository: string, concept: string) => JSON.stringify([repository, concept]);
  let wanted = '';

  const keep = (key: string, repository: string, concept: string, map: AskedMap): Kept => {
    const before = kept.get(key);
    if (before?.map === map) return before;
    const stamped = createStampedRead<TicketsAbout | null>({
      readStamp: () => readStampOf(repository),
      read: async () => {
        // Another concept was chosen while the stamp was read.
        if (wanted !== key) throw new Error('superseded');
        const reply = await readTicketsAbout(repository, { kind: 'concept', slug: concept, map });
        if (reply.kind === 'failed') throw new Error(reply.failure.code);
        const told = reply.value;
        const last = kept.get(key)?.answer ?? null;
        if (told.kind === 'unread') {
          // A folder that could be read a moment ago keeps its number.
          if (told.why === 'unreadable' && last) throw new Error(told.why);
          return told.why === 'no-repository' ? { kind: 'no-place' } : { kind: 'not-counted' };
        }
        // The page knows a map that moved by its next look, and old tickets are read on meanwhile.
        if (told.kind === 'map-moved' || told.isStillReading) {
          stamped.readNext();
          return last ?? (told.kind === 'read' && told.rows.length > 0 ? { kind: 'not-counted' } : null);
        }
        return told.hasMore ? { kind: 'not-counted' } : { kind: 'counted', count: told.rows.length };
      },
      beatMs: Infinity,
      now: () => performance.now(),
    });
    const next = { map, stamped, answer: before?.answer ?? null };
    kept.delete(key);
    kept.set(key, next);
    if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
    return next;
  };

  return {
    /** The last answer about a concept, also one from before the map or the tickets moved. */
    known: (repository: string, concept: string): TicketsAbout | null => kept.get(keyOf(repository, concept))?.answer ?? null,
    async read(repository: string, concept: string, map: AskedMap): Promise<TicketsAbout | null> {
      const key = keyOf(repository, concept);
      wanted = key;
      return inTurn(async () => {
        const one = keep(key, repository, concept, map);
        one.answer = await one.stamped.look();
        return one.answer;
      });
    },
    /** A ticket edited in place moves no stamp, so each count is asked for anew. */
    readNext() {
      for (const { stamped } of kept.values()) stamped.readNext();
    },
  };
}
