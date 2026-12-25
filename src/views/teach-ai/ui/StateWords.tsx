import { useTranslations } from 'use-intl';

import type { CaseState } from '../model/job-work';
import { useSeconds } from './use-seconds';

/** How long the agent is at a case, told once a second. */
export function WritingSeconds({ since, again }: { since: number; again: boolean }) {
  const t = useTranslations('teachAi');
  const seconds = useSeconds(since);
  return t(again ? 'results.rewritingFor' : 'run.workingOne', { seconds });
}

/** What a row says of its case; a case that is done lets its own words speak. */
export function StateWords({ state }: { state: Exclude<CaseState, { kind: 'done' }> }) {
  const t = useTranslations('teachAi');
  switch (state.kind) {
    case 'writing': return state.again ? t('results.rewriting') : <WritingSeconds since={state.since} again={false} />;
    case 'waiting': return t('results.waiting');
    case 'left': return t('results.notDone');
    case 'held': return t('results.none');
    case 'asks': return state.count > 1 ? t('results.notDecidedMany', { count: state.count }) : t('results.notDecided');
    case 'copied': return t('results.copied');
    case 'doubt': return t('results.doubt');
    case 'fill': return t('results.fillIn');
  }
}
