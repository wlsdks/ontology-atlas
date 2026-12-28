import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { worktreeGroupsOf } from '@/shared/lib/work-status/signals/worktree-groups';

import type { Monitor } from '../../model/monitor-view';

/** What is left in the worktrees, in a few words; `null` until every one is read, since a figure that counts up as they come would say something is happening. */
export function useTreesWords({ worktrees, activity, sessions }: Monitor): string | null {
  const t = useTranslations('workStatus.trees');
  const groups = useMemo(() => worktreeGroupsOf(worktrees, activity, sessions), [worktrees, activity, sessions]);
  if (groups.length === 0 || groups.some(({ lines }) => lines.some(({ left }) => left.kind === 'reading'))) return null;
  const countOf = (key: 'unfinished' | 'merged') => groups.find((group) => group.key === key)?.lines.length ?? 0;
  const [unfinished, merged] = [countOf('unfinished'), countOf('merged')];
  const words = [unfinished > 0 ? t('countUnfinished', { count: unfinished }) : null, merged > 0 ? t('countMerged', { count: merged }) : null].filter((each) => each !== null);
  return words.length === 2 ? t('join', { first: words[0]!, second: words[1]! }) : (words[0] ?? t('unchanged'));
}
