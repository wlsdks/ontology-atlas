import { useTranslations } from 'use-intl';

import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';

import { takesMerged, type HeaderState } from '../../model/clean-up-header';

export interface HeadWords {
  title: string;
  /** Under it, each on its own. */
  lines: string[];
}

/** What the head of the area says, without the count of a run; `null` before anything is known. `removalFailure`: why no merged one could go. */
export function useHeadWords(base: string, removalFailure: string | null) {
  const t = useTranslations('thisComputer.cleanUp');
  const disk = useTranslations('workStatus.disk');
  const cleanup = useTranslations('workStatus.cleanup');
  const failure = useFailureLookup();

  const words = (title: string, ...lines: (string | null | undefined)[]): HeadWords => ({ title, lines: lines.filter((line) => line != null) });

  function ended({ gainedGb, isGainUnread, isStopped, sizes, removed, failed, left, putBack }: Extract<HeaderState, { kind: 'ended' }>): HeadWords {
    if (putBack) return words(cleanup('putBack.done', putBack));
    const went = gainedGb === null ? null : gainedGb > 0 ? t('freed', { size: gainedGb }) : removed > 0 ? t('removedCount', { count: removed }) : isGainUnread ? t('clearedUntold') : null;
    const reread = sizes && t(sizes === 'reading' ? 'sizesReading' : went === null ? 'sizesChanged' : 'sizesChangedRest');
    if (isStopped) return words(t('stopped'), went ?? (gainedGb === null ? t('nothingWent') : disk('noGain')), reread);
    if (went !== null) return words(went, reread);
    if (gainedGb !== null) return words(disk('noGain'), disk('note.noGain'), reread);
    if (failed === 'cache') return words(t('notCleared'), reread);
    if (failed === 'removal') return words(t('failed'), failure(removalFailure ?? '') ?? cleanup('failed'));
    if (sizes === 'reading') return words(disk('measuring'), reread);
    return words(left === null ? t('nothing') : left.sizeGb > 0 ? t('title', { size: left.sizeGb }) : t('titleUntold'), reread);
  }

  return (state: HeaderState): HeadWords | null => {
    switch (state.kind) {
      case 'unread':
        return null;
      case 'measuring':
        return words(disk('measuring'));
      case 'checking':
        return words(t('checking', { base }));
      case 'puttingBack':
        return words(cleanup('title.puttingBack'));
      case 'ready':
        return words(state.sizeGb > 0 ? t('title', { size: state.sizeGb }) : t('titleUntold'), state.hasFoundMore ? t('foundMore') : null, ...(takesMerged(state.takes) ? [t('takes', { ...state.takes }), t('removalGoesOn')] : []));
      case 'nothing':
        return words(t('nothing'));
      case 'working':
        return words(state.isByRule ? t('auto.running') : t(state.act));
      case 'ended':
        return ended(state);
      case 'stopping':
        return words(t('stopping'), t('stoppingNote'));
      case 'awaiting':
        return words(t('awaiting'));
    }
  };
}
