import { useEffect, useState } from 'react';

import type { NextPort } from '@/shared/contract/work-status';
import type { Reply } from '@/shared/lib/atlas-client/call';
import { readNextPorts, readServersEnded } from '@/shared/lib/work-status/tauri-work-status';

import { endedOf, type EndedServer } from '../../model/ports';

interface Kept<T> {
  root: string;
  value: T;
}

/** What `ask` answered last for `root`, asked again at each `reading`; an answer that fails leaves the one before. */
function useAsked<T>(ask: ((root: string) => Promise<Reply<T | null>>) | null, root: string, reading: unknown, what: string): T | null {
  const [kept, setKept] = useState<Kept<T> | null>(null);
  const isAsked = ask !== null;
  useEffect(() => {
    if (!ask) return undefined;
    let isOver = false;
    void ask(root).then((reply) => {
      if (!isOver && reply.kind === 'ok' && reply.value !== null) setKept({ root, value: reply.value });
    });
    return () => {
      isOver = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ask` is another function at each render and `what` says when it asks for something else
  }, [root, reading, isAsked, what]);
  return kept?.root === root ? kept.value : null;
}

const NO_SERVER: readonly EndedServer[] = [];

/** The servers of the repository that ended since Atlas started, the newest first. They come of the readings of the load. */
export function useServersEnded(root: string, reading: unknown, asks: boolean): readonly EndedServer[] {
  const read = useAsked(asks ? readServersEnded : null, root, reading, '');
  return read === null ? NO_SERVER : endedOf(read);
}

/** A free port for each of `worktreeIds`, by its id, asked again once a stop has `freed` some; `undefined` until it was read. */
export function useNextPorts(root: string, worktreeIds: readonly string[], reading: unknown, asks: boolean, freed: readonly number[]): ReadonlyMap<string, NextPort['port']> {
  const read = useAsked(asks && worktreeIds.length > 0 ? (at) => readNextPorts(at, [...worktreeIds]) : null, root, reading, [...worktreeIds, ...freed].join('\n'));
  return new Map(read?.map(({ worktreeId, port }) => [worktreeId, port]));
}
