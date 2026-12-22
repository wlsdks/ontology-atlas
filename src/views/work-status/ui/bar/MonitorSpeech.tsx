import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { LiveAnnouncer } from '@/shared/ui';

import type { Monitor } from '../../model/monitor-view';
import { askedAbout, nextSpeech, SILENT } from './speech';

/** Says once, on whatever tab is open, that a session waits or that a load read failed. */
export function MonitorSpeech({ monitor: { waits, load } }: { monitor: Pick<Monitor, 'waits' | 'load'> }) {
  const t = useTranslations('workStatus');
  const card = useTranslations('acpChat.permission');
  const [speech, setSpeech] = useState(SILENT);
  const next = nextSpeech(speech, waits, load.status);
  if (next !== speech) setSpeech(next);
  const { now } = next;
  const message = now === null
    ? ''
    : now.kind === 'loadFailed'
      ? t('tower.failed')
      : now.sessions.map(({ name, agent }) => t('say.waits', { session: name, question: askedAbout(agent.ask) ?? card('unknownTarget') })).join(' ');
  return <LiveAnnouncer message={message} />;
}
