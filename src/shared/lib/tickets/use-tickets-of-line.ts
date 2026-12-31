import { useCallback, useMemo, useState } from 'react';

import type { AskedMap, PartPlace, TicketsOfLineOutput, TicketsUnread } from '@/shared/contract/tickets';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { createLastInTurn } from './last-in-turn';
import { readTicketsOfLine } from './tauri-tickets';
import { useAskedWhileShown } from './use-asked-while-shown';
import { AFTER_A_FAILURE_MS, GO_ON_AFTER_MS, MAP_COMES_AFTER_MS } from './use-tickets-outside-scope';
import { useSteadyMap } from './use-tickets';

type LineRead = Extract<TicketsOfLineOutput, { kind: 'read' }>;

/** `to` is `null` for all the tickets of `from`. */
export interface RelationAsked {
  key: string;
  from: PartPlace;
  to: PartPlace | null;
}

export interface TicketsOfLine {
  /** The rows read so far with the figures of the newest answer; `null` until the first one. */
  read: Omit<LineRead, 'kind' | 'map'> | null;
  /** Why the last question gave none. */
  unread: TicketsUnread | null;
  readMore: () => void;
  readAgain: () => void;
}

interface Kept extends Pick<TicketsOfLine, 'read' | 'unread'> {
  key: string | null;
}

/** The tickets behind `line`, fifty and the next fifty; `null` asks nothing. `map` is the one the line was told by. */
export function useTicketsOfLine(repositoryPath: string, line: RelationAsked | null, map: AskedMap | null, stamp: string): TicketsOfLine {
  const steadyMap = useSteadyMap(map);
  const key = line?.key ?? null;
  const [last, setKept] = useState<Kept>({ key: null, read: null, unread: null });
  const kept: Kept = last.key === key ? last : { key, read: null, unread: null };
  const [wish, setWish] = useState<{ key: string | null; rows: number; attempt: number }>({ key: null, rows: 1, attempt: 0 });
  const rows = wish.key === key ? wish.rows : 1;
  const latestLine = useLatestRef(line);
  const [inTurn] = useState(createLastInTurn);

  const ask = useCallback(async (): Promise<number | null> => {
    const asked = latestLine.current;
    if (asked === null) return null;
    /** Reads fifty after fifty until there are as many as were asked for, or no more. */
    const told = await inTurn(async (): Promise<TicketsOfLineOutput | 'failed'> => {
      let whole: LineRead | null = null;
      for (;;) {
        const reply = await readTicketsOfLine({ repositoryPath, map: steadyMap, from: asked.from, to: asked.to, skip: whole?.rows.length ?? 0 });
        if (reply.kind === 'failed') return 'failed';
        if (reply.value.kind !== 'read') return reply.value;
        const next: LineRead = reply.value;
        whole = whole ? { ...next, rows: [...whole.rows, ...next.rows] } : next;
        if (!next.hasMore || next.rows.length === 0 || whole.rows.length >= rows) return whole;
      }
    }).catch(() => 'overtaken' as const);
    if (told === 'overtaken') return null;
    if (told !== 'failed' && told.kind === 'read') {
      setKept({ key, read: told, unread: null });
      return null;
    }
    if (told !== 'failed' && told.kind === 'reading') return GO_ON_AFTER_MS;
    if (told !== 'failed' && told.kind === 'map-moved') return MAP_COMES_AFTER_MS;
    const unread = told === 'failed' ? 'unreadable' : told.why;
    setKept((before) => ({ key, read: before.key === key ? before.read : null, unread }));
    return unread === 'unreadable' ? AFTER_A_FAILURE_MS : null;
  }, [repositoryPath, key, steadyMap, rows, inTurn, latestLine]);
  useAskedWhileShown(key === null ? null : ask, `${stamp} ${wish.attempt}`);

  return useMemo(() => {
    const count = kept.read?.rows.length ?? 0;
    return {
      read: kept.read,
      unread: kept.unread,
      readMore: () => setWish((before) => ({ key, rows: count + 1, attempt: before.attempt })),
      readAgain: () => setWish((before) => ({ key, rows, attempt: before.attempt + 1 })),
    };
  }, [kept.read, kept.unread, key, rows]);
}
