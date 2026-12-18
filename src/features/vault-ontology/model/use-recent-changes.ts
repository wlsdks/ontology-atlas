import { useMemo } from 'react';

import { recentConceptsOfOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { useGitAnswer, useOpenFolderRoot, type GitQuestion } from './git-answers';

interface RecentChanges {
  recentNodeIds: ReadonlySet<string>;
  /** The newest first; `agoDays` 0 is today. */
  rows: readonly { id: string; agoDays: number }[];
  windowDays: number;
}

export interface RecentChangesLens extends RecentChanges {
  /** Git is being asked for the first time. */
  reading: boolean;
}

/** The window named before there is an answer, the widest Rust tries. */
const WIDEST_WINDOW_DAYS = 7;
const NONE: Omit<RecentChanges, 'windowDays'> = { recentNodeIds: new Set(), rows: [] };

function recentQuestion(days: number | null): GitQuestion<RecentChanges> {
  return {
    key: `recent-concepts:${days ?? 'narrowing'}`,
    async ask(at, look, folder) {
      const reply = await recentConceptsOfOpenVault(at, look, Date.now(), days);
      if (reply.answer === 'history-moving') return 'moving';
      const { nodes } = folder.ontology;
      const rows = reply.concepts.flatMap(({ concept, agoDays }) => {
        const id = nodes[concept]?.id;
        return id === undefined ? [] : [{ id, agoDays }];
      });
      return { value: { recentNodeIds: new Set(rows.map((row) => row.id)), rows, windowDays: reply.windowDays } };
    },
    isSame: (shown, next) =>
      shown.windowDays === next.windowDays &&
      shown.rows.length === next.rows.length &&
      shown.rows.every((row, at) => row.id === next.rows[at]!.id && row.agoDays === next.rows[at]!.agoDays),
  };
}

/**
 * The concepts whose note changed lately, judged by Rust over `days` or, with none named, over the
 * widest of 7, 3 and 1 days that at most half the listed concepts pass. The map and the INDEX lens
 * share this hook.
 */
export function useAdaptiveRecentChanges(days?: number): RecentChangesLens {
  const root = useOpenFolderRoot();
  const question = useMemo(() => recentQuestion(days ?? null), [days]);
  const { value, status } = useGitAnswer(question);
  return useMemo(() => {
    if (value) return { ...value, reading: false };
    return { ...NONE, windowDays: days ?? WIDEST_WINDOW_DAYS, reading: root !== null && status !== 'unreadable' };
  }, [value, status, root, days]);
}
