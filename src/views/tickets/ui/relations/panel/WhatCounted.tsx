import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { OutsideScope } from '@/shared/lib/tickets/use-tickets-outside-scope';
import { textPressClass } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';

import { Fold } from './Fold';

type Told = NonNullable<OutsideScope['last']>;

/** What the scopes tickets went beyond were counted from, and what was left out and why. */
export function WhatCounted({ last: { told, map, isMapUnread }, isStale }: { last: Told; isStale: boolean; }) {
  const all = useTranslations('tickets');
  const t = useTranslations('tickets.relations');
  const [isOpen, setOpen] = useState(false);
  const { basis: { compared, withoutScope, needsMap, notReadable } } = told;
  const reasons = [['withoutScope', withoutScope], ['needsMap', needsMap], ['notReadable', notReadable]] as const;
  const left = withoutScope + needsMap + notReadable;
  return (
    <div className="pt-2 text-body leading-body text-[color:var(--color-text-tertiary)]">
      {isStale ? <p role="status" className="pb-1.5">{all('stale')}</p> : null}
      <Fold label={t('basis', { n: compared })} isOpen={isOpen} onToggle={() => setOpen(!isOpen)} className="font-normal text-[color:var(--color-text-tertiary)]">
        <div className="flex flex-col gap-1.5 break-keep pl-4.5 pt-1.5">
          {left > 0 ? <p>{t('notCompared', { n: left })}</p> : null}
          {reasons.map(([why, n]) => (n > 0 ? <p key={why}>{t(why, { n })}</p> : null))}
          <p>{t('counts')}</p>
          {told.isMapHistoryKnown ? null : <p>{t('historyUnknown')}</p>}
          {told.isKept ? null : <p>{t('notKept')}</p>}
          {isMapUnread ? <p>{t('mapUnread')}</p> : map === null || told.map !== 'read' ? <p>{t('noMap')} <Link to="/$locale/topology/" className={textPressClass({})}>{t('openMap')}</Link></p> : null}
        </div>
      </Fold>
    </div>
  );
}
