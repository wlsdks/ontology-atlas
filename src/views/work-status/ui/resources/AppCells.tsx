import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { JOINED_BLOCK_CLASS, PART_FOCUS_CLASS } from './joined-block';
import { MorePorts } from './MorePorts';
import type { AppPorts } from './port-lines';
import { RESOURCE_FORM, type ResourceSize } from './resource-form';
import { useOpenFor } from './use-open-for';

const PORTS_IN_ONE_COLUMN = 3;
const PORTS_IN_TWO_COLUMNS = 7;
const SHOWN_BESIDE_A_COUNT = 6;

/** The ports of apps and of macOS, which nothing here stops: a cell for each app. Each cell draws the line around itself on the block's ground, so a place without a cell is ground too. */
export function AppCells({ apps, size, dim, underServers, nowMs }: { apps: readonly AppPorts[]; size: ResourceSize; dim: boolean; underServers: boolean; nowMs: number }) {
  const t = useTranslations('workStatus');
  const openFor = useOpenFor({ short: size === 's' });
  const heading = useId();
  return (
    <>
      <h3 id={heading} className={cn('mb-2 text-label leading-label text-[color:var(--color-text-tertiary)]', underServers && 'mt-4')}>{t('resources.apps')}</h3>
      <ul aria-labelledby={heading} className={cn(JOINED_BLOCK_CLASS, 'bg-[color:var(--color-overlay-2)]', dim && 'opacity-55')} style={{ gridTemplateColumns: `repeat(${RESOURCE_FORM[size].appCells}, minmax(0, 1fr))` }}>
        {apps.map(({ key, ports, holder, tool, name, folders, startedAtMs }) => {
          const what = name ?? t(`load.tool.${tool}`);
          const shown = ports.length > PORTS_IN_TWO_COLUMNS ? SHOWN_BESIDE_A_COUNT : ports.length;
          return (
            <li key={key} tabIndex={-1} data-testid="monitor-port" data-port-line={key} data-port={ports[0]}
              className={cn(PART_FOCUS_CLASS, 'h-18 whitespace-nowrap px-3 py-2 text-[color:var(--color-text-secondary)] ring-1 ring-[color:var(--color-elevated)]', ports.length > PORTS_IN_ONE_COLUMN && 'col-span-2')}>
              <div className="flex gap-2 font-mono font-[var(--font-weight-emphasis)] tabular-nums">
                {ports.slice(0, shown).map(port => <span key={port}>{port}</span>)}
                <MorePorts ports={ports.slice(shown)} />
              </div>
              <div className="flex items-baseline gap-2">
                <span title={what} className="truncate">{what}</span>
                {holder === 'macos' ? <span className="flex-none text-label leading-label text-[color:var(--color-text-tertiary)]">{t('resources.macos')}</span> : null}
              </div>
              <div className="flex gap-2 text-label leading-label text-[color:var(--color-text-tertiary)]">
                {startedAtMs === null ? null : <span className="flex-none tabular-nums">{openFor(startedAtMs, nowMs)}</span>}
                {folders.length > 0 ? <span title={folders.join(', ')} className="truncate">{folders.join(', ')}</span> : null}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
