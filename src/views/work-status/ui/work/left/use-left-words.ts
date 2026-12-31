import { useTranslations } from 'use-intl';

import type { LeftInRow } from '../../../model/work/left-to-do';

/** What is left in a worktree, in a row's few words. */
export function useLeftWords(left: LeftInRow | null): string | null {
  const t = useTranslations('workStatus.left.row');
  if (left === null) return null;
  return 'count' in left ? t(left.is, { count: left.count }) : t(left.is);
}
