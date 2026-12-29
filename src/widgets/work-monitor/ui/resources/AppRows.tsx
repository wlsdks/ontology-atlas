import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { PART_FOCUS_CLASS, PORT_NUMBERS_CLASS } from './port-row';
import { MorePorts } from './MorePorts';
import type { AppPorts } from './port-lines';
import { useOpenFor } from './use-open-for';

const SHOWN_PORTS = 2;

/** The ports of apps and of macOS, which nothing here stops: a line for each app. */
export function AppRows({ apps, dim, underServers, nowMs }: { apps: readonly AppPorts[]; dim: boolean; underServers: boolean; nowMs: number }) {
  const t = useTranslations('workStatus');
  const openFor = useOpenFor();
  const heading = useId();
  return (
    <>
      <h3 id={heading} className={cn('flex h-7 items-center text-label leading-label text-[color:var(--color-text-tertiary)]', underServers && 'mt-2')}>{t('resources.apps')}</h3>
      <ul aria-labelledby={heading} className={cn(dim && 'opacity-55')}>
        {apps.map(({ key, ports, holder, tool, name, folders, startedAtMs }) => {
          const what = name ?? t(`load.tool.${tool}`);
          return (
            <li key={key} tabIndex={-1} data-testid="monitor-port" data-port-line={key} data-port={ports[0]} className={cn(PART_FOCUS_CLASS, 'flex h-7 items-center whitespace-nowrap text-[color:var(--color-text-secondary)]')}>
              <span className={PORT_NUMBERS_CLASS}>
                {ports.slice(0, SHOWN_PORTS).map(port => <span key={port}>{port}</span>)}
                <MorePorts ports={ports.slice(SHOWN_PORTS)} />
              </span>
              <span title={what} className="min-w-0 truncate">{what}</span>
              {holder === 'macos' || folders.length > 0 ? <span title={folders.join(', ')} className="ml-2 min-w-8 flex-1 truncate text-label text-[color:var(--color-text-tertiary)]">{holder === 'macos' ? t('resources.macos') : folders.join(', ')}</span> : null}
              {startedAtMs === null ? null : <span className="ml-auto flex-none pl-3 text-label tabular-nums text-[color:var(--color-text-tertiary)]">{openFor(startedAtMs, nowMs)}</span>}
            </li>
          );
        })}
      </ul>
    </>
  );
}
