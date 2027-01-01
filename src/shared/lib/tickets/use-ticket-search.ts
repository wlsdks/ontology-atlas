import { useCallback, useEffect, useState } from 'react';

import type { AskedMap, RowRead } from '@/shared/contract/tickets';
import { call } from '@/shared/lib/atlas-client/call';
import { pollAgain } from '@/shared/lib/scheduling/delays';
import { useDebounced } from '@/shared/lib/scheduling/use-debounced';

import { useSteadyMap } from './use-tickets';

const FIND_AFTER_MS = 150;
/** Old tickets are read in the background; asked again, the search goes on. */
const GO_ON_AFTER_MS = 1_000;

export interface TicketSearch {
  /** `null` until the first answer. */
  rows: readonly RowRead[] | null;
  hasMore: boolean;
  isStillReading: boolean;
  hasFailed: boolean;
}

type Found = TicketSearch & { of: string };

const NOTHING: TicketSearch = { rows: null, hasMore: false, isStillReading: false, hasFailed: false };
const NO_ROWS: Found = { ...NOTHING, of: '' };

/** The tickets that hold every word of `text`, finished ones too, and the next fifty of them; `map` says what their concepts are called now. Nothing is asked for an empty text. */
export function useTicketSearch(repositoryPath: string, text: string, map: AskedMap | null): TicketSearch & { readMore: () => void } {
  const steadyMap = useSteadyMap(map);
  const settled = useDebounced(text.trim(), FIND_AFTER_MS);
  const [found, setFound] = useState(NO_ROWS);
  const ask = useCallback((skip: number) => call('tickets_search', { repositoryPath, text: settled, skip, map: steadyMap }).then((reply) => (before: Found): Found => {
    const kept = before.of === settled ? before.rows : null;
    if (reply.kind === 'failed' || reply.value.kind !== 'read') return { ...NOTHING, rows: kept, hasFailed: true, of: settled };
    const { rows, hasMore, isStillReading } = reply.value;
    return { rows: skip > 0 && kept ? [...kept.slice(0, skip), ...rows] : rows, hasMore, isStillReading, hasFailed: false, of: settled };
  }), [repositoryPath, settled, steadyMap]);
  useEffect(() => {
    if (settled === '') return undefined;
    let isAsked = true;
    void ask(0).then((next) => isAsked && setFound(next));
    return () => {
      isAsked = false;
    };
  }, [ask, settled]);
  /** What is shown, read again: as many pages as the person opened. */
  const askShown = useCallback(async (shown: number) => {
    let answer = await ask(0);
    let read = answer(NO_ROWS);
    while (read.hasMore && read.rows !== null && read.rows.length < shown) {
      answer = await ask(read.rows.length);
      read = answer(read);
    }
    if (read.hasFailed) return answer;
    const found = read.rows?.length ?? 0;
    return (before: Found): Found => {
      // A read that ran out of time found fewer than stand here. A new list has the next poll asked.
      const isCutShort = read.isStillReading && before.of === read.of && found < (before.rows?.length ?? 0);
      return isCutShort ? { ...before, rows: [...(before.rows ?? [])] } : read;
    };
  }, [ask]);
  const { of, rows, isStillReading } = found;
  useEffect(() => {
    if (!isStillReading || of !== settled) return undefined;
    let isAsked = true;
    const cancel = pollAgain(() => void askShown(rows?.length ?? 0).then((next) => isAsked && setFound(next)), GO_ON_AFTER_MS);
    return () => {
      isAsked = false;
      cancel();
    };
  }, [askShown, of, settled, isStillReading, rows]);
  const readMore = () => void ask(rows?.length ?? 0).then((next) => setFound((before) => (before.of === settled ? next(before) : before)));
  // The answer to the words before stands until the next one comes; an emptied field has none.
  return { ...(settled === '' ? NOTHING : found), readMore };
}
