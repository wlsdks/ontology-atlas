import { useTranslations } from 'use-intl';

import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';

import type { HeaderState } from '../../model/clean-up-header';

export interface HeadWords {
  title: string;
  second?: string;
}

/** What the head of the area says, without the count of a run; `null` before anything is known. `removalFailure`: why no merged one could go. */
export function useHeadWords(base: string, removalFailure: string | null) {
  const t = useTranslations('thisComputer.cleanUp');
  const disk = useTranslations('workStatus.disk');
  const cleanup = useTranslations('workStatus.cleanup');
  const failure = useFailureLookup();

  function ended({ gainedGb, isGainUnread, removed, failed, left, putBack }: Extract<HeaderState, { kind: 'ended' }>): HeadWords {
    if (putBack) return { title: cleanup('putBack.done', putBack) };
    if (gainedGb !== null && gainedGb > 0) return { title: t('freed', { size: gainedGb }) };
    if (gainedGb !== null && removed > 0) return { title: t('removedCount', { count: removed }) };
    if (isGainUnread) return { title: t('clearedUntold') };
    if (gainedGb !== null) return { title: disk('noGain'), second: disk('note.noGain') };
    if (failed === 'cache') return { title: disk('failed') };
    if (failed === 'removal') return { title: t('failed'), second: failure(removalFailure ?? '') ?? cleanup('failed') };
    return { title: left === null ? t('nothing') : left.sizeGb > 0 ? t('title', { size: left.sizeGb }) : t('titleUntold') };
  }

  const changed = (afterGb: number | null) => (afterGb === null ? undefined : afterGb > 0 ? t('sizesChangedAfter', { size: afterGb }) : t('sizesChanged'));

  return (state: HeaderState): HeadWords | null => {
    switch (state.kind) {
      case 'unread':
        return null;
      case 'measuring':
        return { title: disk('measuring') };
      case 'checking':
        return { title: t('checking', { base }) };
      case 'puttingBack':
        return { title: cleanup('title.puttingBack') };
      case 'ready':
        return { title: state.sizeGb > 0 ? t('title', { size: state.sizeGb }) : t('titleUntold'), second: state.hasFoundMore ? t('foundMore') : changed(state.changedAfterGb) };
      case 'nothing':
        return { title: t('nothing'), second: changed(state.changedAfterGb) };
      case 'working':
        return { title: state.isByRule ? t('auto.running') : t(state.act) };
      case 'ended':
        return ended(state);
      default:
        return { title: t(state.kind) };
    }
  };
}
