import { useEffect, useEffectEvent, useState } from 'react';

import type { RemovalsTold, Taken } from '@/shared/contract/vault';
import type { RecentVaultRow } from '../lib/recent-vault-row';
import { useRemovalSentence, type TellRemovals } from './use-removal-notes';

/** What `all` takes that none of `each` does. */
function onlyTogether(each: readonly Taken[], all: Taken): Taken {
  const isNew = (field: 'maps' | 'pausedMaps' | 'codeFolders') => (path: string) => !each.some((taken) => taken[field].includes(path));
  return {
    maps: all.maps.filter(isNew('maps')),
    pausedMaps: all.pausedMaps.filter(isNew('pausedMaps')),
    codeFolders: all.codeFolders.filter(isNew('codeFolders')),
    unchecked: all.unchecked && !each.some((taken) => taken.unchecked),
  };
}

/** What forgetting each of `rows` takes with it, and what only forgetting them all does. `asking` until the app answered for these rows. */
export function useMissingFolderNotes(rows: readonly RecentVaultRow[], tellRemovals: TellRemovals) {
  const sentenceOf = useRemovalSentence();
  const [answer, setAnswer] = useState<{ rows: string; told: RemovalsTold | 'untold' } | null>(null);
  const identity = rows.map((row) => row.key).join('\n');
  const ask = useEffectEvent(() => tellRemovals([...rows.map((row) => [row.record]), rows.map((row) => row.record)]).catch(() => 'untold' as const));
  useEffect(() => {
    if (identity === '') return;
    let isCurrent = true;
    void ask().then((told) => {
      if (isCurrent) setAnswer({ rows: identity, told });
    });
    return () => {
      isCurrent = false;
      setAnswer(null);
    };
  }, [identity]);

  const isTold = answer?.rows === identity;
  const removals = isTold && answer.told !== 'untold' ? answer.told.removals : [];
  const each = removals.slice(0, rows.length);
  const all = removals[rows.length];
  return {
    asking: rows.length > 0 && !isTold,
    noteOf: (key: string) => {
      const taken = each[rows.findIndex((row) => row.key === key)];
      return taken ? sentenceOf(taken) : null;
    },
    allNote: isTold ? sentenceOf(all ? onlyTogether(each, all) : 'untold') : null,
  };
}
