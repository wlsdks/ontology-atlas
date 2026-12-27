import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { LiveAnnouncer } from '@/shared/ui';

import type { Monitor } from '../../model/monitor-view';
import { nextSpeech, SILENT } from './speech';

/** Says once, on whatever tab is open, that a session waits, that a load read failed or that it is back. */
export function MonitorSpeech({ monitor: { waits, load } }: { monitor: Pick<Monitor, 'waits' | 'load'> }) {
  const t = useTranslations('workStatus');
  const card = useTranslations('agentTalk.permission');
  const [speech, setSpeech] = useState(SILENT);
  const next = nextSpeech(speech, waits, load.status);
  if (next !== speech) setSpeech(next);
  const { now } = next;
  const message = now === null
    ? ''
    : now.kind !== 'waits'
      ? t(now.kind === 'loadFailed' ? 'tower.failed' : 'say.loadBack')
      : now.requests.map(({ name, about }) => t('say.waits', { session: name, question: about ?? card('unknownTarget') })).join(' ');
  return <LiveAnnouncer message={message} />;
}
