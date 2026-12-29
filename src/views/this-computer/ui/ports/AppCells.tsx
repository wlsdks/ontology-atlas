import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';

import { evenRows, type AppGroup } from '../../model/ports';
import { HolderSign } from './HolderSign';
import { AWAY, FOUND, STEPS } from './PortCells';

const GAP = 4;
const CHIP = 53;
const PADDING = 36;

function AppCell({ group, width, typed }: { group: AppGroup; width: number; typed: number | null }) {
  const { isMacos, app, ports } = group;
  const name = group.name ?? 'macOS';
  const holds = typed !== null && ports.some(({ port }) => port === typed);
  const fit = Math.max(1, Math.floor((width - PADDING + GAP) / (CHIP + GAP)));
  const shown = ports.length <= fit ? ports : ports.slice(0, fit - 1);
  // The port that was asked for is never among those only counted.
  const asked = ports.find(({ port }) => port === typed);
  const drawn = asked && !shown.includes(asked) ? [...shown.slice(0, -1), asked] : shown;
  const rest = ports.filter((port) => !drawn.includes(port));
  return (
    <li data-testid="ports-app" className={cn('flex h-37 flex-none flex-col justify-between rounded-chip bg-[color:var(--color-elevated)] px-4.5 py-5', STEPS, typed !== null && !holds && AWAY)} style={{ width }}>
      <span className="flex min-w-0 items-center gap-3">
        <HolderSign app={app} isMacos={isMacos} size="large" />
        <span className="truncate text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]" title={name}>{name}</span>
      </span>
      <span className="flex gap-1 font-mono tabular-nums">
        {drawn.map(({ port, of }) => (
          <span key={port} title={isMacos && of ? of : undefined} data-found={port === typed || undefined}
            className={cn('grid h-10 w-[53px] place-items-center rounded-chip', STEPS, port === typed ? FOUND : 'bg-[color:var(--work-part-unheld)] text-[color:var(--color-text-primary)]', typed !== null && holds && port !== typed && AWAY)}>{port}</span>
        ))}
        {rest.length > 0 ? <span title={rest.map(({ port }) => port).join(', ')} className={cn('grid h-10 w-[53px] place-items-center rounded-chip bg-[color:var(--work-part-unheld)] text-[color:var(--color-text-primary)]', STEPS, typed !== null && AWAY)}>{`+${rest.length}`}</span> : null}
      </span>
    </li>
  );
}

/** Apps and macOS, which nothing here stops, in rows that each fill the width. */
export function AppCells({ groups, width, most, typed }: { groups: readonly AppGroup[]; width: number; most: 3 | 5; typed: number | null }) {
  const t = useTranslations('thisComputer.ports');
  if (groups.length === 0) return null;
  return (
    <section aria-label={t('apps')} className="mt-8">
      <h2 className={cn('flex h-7 items-center text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]', STEPS, typed !== null && AWAY)}>{t('apps')}</h2>
      <div className="mt-4 flex flex-col gap-1">
        {evenRows(groups, most).map((row) => (
          <ul key={row[0]!.key} className="flex gap-1">
            {row.map((group) => <AppCell key={group.key} group={group} width={(width - GAP * (row.length - 1)) / row.length} typed={typed} />)}
          </ul>
        ))}
      </div>
    </section>
  );
}
