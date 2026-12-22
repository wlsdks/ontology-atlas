import { useState } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useViewportBelow } from '@/shared/lib/use-viewport-below';

import type { Monitor } from '../../model/monitor-view';
import { createFieldPointing } from './field/field-pointing';
import { FieldPane } from './field/FieldPane';
import type { ListSize } from './list-layout';
import { SessionList } from './SessionList';

/** Every session of the repository at left, and the files they work in at right. */
export function SessionsTab({ monitor }: { monitor: Monitor }) {
  const t = useTranslations('workStatus.platform');
  const small = useViewportBelow(1200);
  const wide = !useViewportBelow(1801);
  const size: ListSize = small ? 's' : wide ? 'w' : 'm';
  const [pointing] = useState(createFieldPointing);
  if (monitor.platform === 'windows') return <p className="px-10 pt-12 text-body leading-body text-[color:var(--color-text-secondary)]">{t('windows')}</p>;
  return (
    <div className={cn('flex min-h-0 flex-1 bg-[color:var(--color-panel)]', wide ? 'pl-11.5' : 'pl-5')}>
      <SessionList monitor={monitor} size={size} pointing={pointing} />
      <div className="relative min-w-0 flex-1">
        <FieldPane monitor={monitor} pointing={pointing} />
      </div>
    </div>
  );
}
