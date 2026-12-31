import { useCallback, useEffect, useRef, useState } from 'react';

import type { AskedMap, RowRead } from '@/shared/contract/tickets';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { createLastInTurn } from './last-in-turn';
import { readTicketsAbout } from './tauri-tickets';
import type { TicketSearch } from './use-ticket-search';
import { useSteadyMap } from './use-tickets';

/** Old tickets are read in the background, and the page knows a map that moved by its next look. */
const GO_ON_AFTER_MS = 1_000;
const AFTER_A_FAILURE_MS = 10_000;

interface Found extends TicketSearch {
  concept: string | null;
  /** The answer is not whole, so it is asked for again after this long. */
  againMs: number | null;
}

const NOTHING: Found = { concept: null, rows: null, hasMore: false, isStillReading: false, hasFailed: false, againMs: null };

/**
 * The tickets about `concept`, finished ones too, fifty and the next fifty of them; `null` asks nothing. They are
 * read again when `stamp`, that of the repository's list, is another.
 */
export function useTicketsOfConcept(repositoryPath: string, concept: string | null, map: AskedMap | null, stamp: string): TicketSearch & { readMore: () => void } {
  const steadyMap = useSteadyMap(map);
  const [last, setFound] = useState<Found>(NOTHING);
  const found = last.concept === concept ? last : NOTHING;
  const [inTurn] = useState(createLastInTurn);
  const isShown = useRef(true);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);

  /** Reads until there are `most` rows or no more. */
  const read = useCallback(
    async (most: number) => {
      if (concept === null || steadyMap === null) return;
      const part = { kind: 'concept', slug: concept, map: steadyMap } as const;
      const rows: RowRead[] = [];
      const told = await inTurn(async () => {
        for (;;) {
          const reply = await readTicketsAbout(repositoryPath, part, rows.length);
          if (reply.kind === 'failed' || reply.value.kind !== 'read') return reply.kind === 'ok' && reply.value.kind === 'map-moved' ? 'map-moved' : 'failed';
          rows.push(...reply.value.rows);
          if (!reply.value.hasMore || rows.length >= most) return reply.value;
        }
      }).catch(() => 'overtaken' as const);
      if (told === 'overtaken' || !isShown.current) return;
      setFound((before): Found => {
        const kept = before.concept === concept ? before : { ...NOTHING, concept };
        if (told === 'map-moved') return { ...kept, againMs: GO_ON_AFTER_MS };
        if (told === 'failed') return { ...kept, hasFailed: true, againMs: AFTER_A_FAILURE_MS };
        const { hasMore, isStillReading } = told;
        return { concept, rows, hasMore, isStillReading, hasFailed: false, againMs: isStillReading ? GO_ON_AFTER_MS : null };
      });
    },
    [repositoryPath, concept, steadyMap, inTurn],
  );

  const count = found.rows?.length ?? 0;
  const latestCount = useLatestRef(count);
  useEffect(() => {
    void read(latestCount.current);
  }, [read, stamp, latestCount]);
  useEffect(() => (found.againMs === null ? undefined : pollAgain(() => void read(latestCount.current), found.againMs)), [found, read, latestCount]);
  return { ...found, readMore: () => void read(count + 1) };
}
