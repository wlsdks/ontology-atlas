import { useTranslations } from 'use-intl';

import type { Refusal } from '../../model/work/work-desk';

/** Why nothing was started or changed, and what the person can do about it. */
export function useRefusalWords(): (why: Refusal) => string {
  const t = useTranslations('workStatus.startWork');
  return (why) => {
    switch (why.is) {
      case 'tooLong':
        return t('tooLong', { max: why.most, count: why.count });
      case 'tooManyTerminals':
        return t('fail.limit', { count: why.most });
      case 'insideAnother':
        return t('fail.insideAnother', { repository: why.repository });
      case 'nameTaken':
        return t('fail.nameTaken', { free: why.free });
      case 'noTerminal':
        return t('fail.shell');
      case 'notSupportedHere':
        return t('macOnly');
      case 'notGranted':
      case 'noRepository':
      case 'noCommit':
      case 'nameInvalid':
      case 'alreadyStarting':
      case 'folderGone':
      case 'notSaved':
      case 'busy':
      case 'agentRuns':
      case 'unknown':
      case 'notItsCheckout':
      case 'terminalsRun':
        return t(`fail.${why.is}`);
      default:
        return t('fail.other');
    }
  };
}
