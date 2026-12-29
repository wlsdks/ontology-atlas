import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import type { AppPorts } from './port-lines';
import { PART_FOCUS_CLASS, PORT_AGE_CLASS, PORT_COLUMNS_CLASS, PORT_GROUP_CLASS } from './port-row';
import { PortNumbers } from './PortNumbers';
import { useOpenFor } from './use-open-for';

/** The ports of apps and of macOS, which nothing here stops: a line for each app. */
export function AppRows({ apps, dim, nowMs }: { apps: readonly AppPorts[]; dim: boolean; nowMs: number }) {
  const t = useTranslations('workStatus');
  const openFor = useOpenFor();
  const heading = useId();
  return (
    <div className="mt-2 first:mt-0">
      <h4 id={heading} className={PORT_GROUP_CLASS}>{t('resources.apps')}</h4>
      <ul aria-labelledby={heading} className={cn(dim && 'opacity-55')}>
        {apps.map(({ key, ports, holder, tool, name, folders, startedAtMs }) => {
          const what = name ?? t(`load.tool.${tool}`);
          const where = holder === 'macos' ? t('resources.macos') : folders.join(', ');
          return (
            <li key={key} tabIndex={-1} data-testid="monitor-port" data-port-line={key} data-port={ports[0]} className={cn(PART_FOCUS_CLASS, PORT_COLUMNS_CLASS, 'text-[color:var(--color-text-secondary)]')}>
              <span className="flex min-w-0 items-baseline gap-2">
                <span title={what} className="truncate">{what}</span>
                {where ? <span title={where} className="min-w-8 truncate text-label leading-label text-[color:var(--color-text-tertiary)]">{where}</span> : null}
              </span>
              <PortNumbers ports={ports} />
              <span className={PORT_AGE_CLASS}>{startedAtMs === null ? null : openFor(startedAtMs, nowMs)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
