import { useTranslations } from 'use-intl';

import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';

import type { HeaderState } from '../../model/clean-up-header';

/** The words of the page's first line, without the count of a run. `removalFailure`: why no merged one could go. */
export function useHeaderWords(base: string, removalFailure: string | null) {
  const t = useTranslations('thisComputer.cleanUp');
  const disk = useTranslations('workStatus.disk');
  const cleanup = useTranslations('workStatus.cleanup');
  const failure = useFailureLookup();

  function ended({ gainedGb, removed, failed, left, putBack }: Extract<HeaderState, { kind: 'ended' }>): string | null {
    if (putBack) return cleanup('putBack.done', putBack);
    if (gainedGb !== null) return gainedGb > 0 ? t('freed', { size: gainedGb }) : removed > 0 ? t('removedCount', { count: removed }) : disk('noGain');
    if (failed === 'cache') return disk('failed');
    if (failed === 'removal') return failure(removalFailure ?? '') ?? cleanup('failed');
    return left ? null : t('nothing');
  }

  return (state: HeaderState): string | null => {
    switch (state.kind) {
      case 'unread':
        return null;
      case 'measuring':
        return disk('measuring');
      case 'checking':
        return t('checking', { base });
      case 'puttingBack':
        return cleanup('title.puttingBack');
      case 'ready':
        return state.hasFoundMore ? t('foundMore') : state.hasFetchFailed ? t('fetchFailed') : null;
      case 'nothing':
        return t(state.hasFetchFailed ? 'fetchFailed' : 'nothing');
      case 'working':
        return t(state.act);
      case 'ended':
        return ended(state);
      default:
        return t(state.kind);
    }
  };
}
