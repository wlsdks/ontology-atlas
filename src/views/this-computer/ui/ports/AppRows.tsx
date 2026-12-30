import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { NOTHING, readsOneOrMore } from '@/widgets/work-monitor';

import type { AppRow } from '../../model/ports';
import { Box, rowClass, Strip } from '../frame/Box';
import { HolderSign } from './HolderSign';
import { awayClass, EMPHASIS, FOCUS, PORT_FACE, useRowStop } from './row-parts';

const HEIGHTS = { full: { least: 32, most: 44 }, folded: { least: 48, most: 56 } };
const SHOWN = 3;

/** The first ports of an app; one that was asked for is never among those only counted. */
function shownOf(ports: readonly number[], asked: number | null): number[] {
  const first = ports.slice(0, SHOWN);
  return asked !== null && ports.includes(asked) && !first.includes(asked) ? [...first.slice(0, -1), asked] : first;
}

/** Apps and macOS, which nothing here ends, each with its ports and what it holds of the memory. */
export function AppRows({ apps, openPort, isAway, onOpen, isFolded, isStale }: { apps: readonly AppRow[]; openPort: number | null; isAway: (ports: readonly number[], words: readonly (string | null)[]) => boolean; onOpen: (port: number) => void; isFolded: boolean; isStale: boolean }) {
  const t = useTranslations('thisComputer.ports');
  const resources = useTranslations('workStatus.resources');
  const tool = useTranslations('workStatus.load.tool');
  const openKey = openPort === null ? undefined : apps.find(({ ports }) => ports.includes(openPort))?.key;
  const stopOf = useRowStop(apps.map(({ key }) => key), openKey);
  if (apps.length === 0) return null;
  const most = Math.max(...apps.map(({ gb }) => gb ?? 0));
  return (
    <>
      <Strip label={resources('apps')} count={t('portCount', { count: apps.reduce((sum, { ports }) => sum + ports.length, 0) })}>
        <span className="justify-self-end whitespace-nowrap [grid-column:cores/memory] [grid-row:1] @max-[860px]/list:[grid-row:1/3]">{resources('memoryGb')}</span>
      </Strip>
      <Box tone="sunk" rows={apps.length} heights={HEIGHTS[isFolded ? 'folded' : 'full']} label={resources('apps')} testId="ports-apps">
        {apps.map(({ key, isMacos, app, name: own, tool: kind, ports, gb }) => {
          const name = isMacos ? resources('macos') : (own ?? tool(kind));
          const away = isAway(ports, [name]);
          const isOpen = key === openKey;
          const shown = shownOf(ports, openPort);
          return (
            <li key={key} data-testid="ports-app" className={cn(rowClass({ isOpen, canPress: true }), awayClass(away, isStale))}>
              <button type="button" {...stopOf(key)} data-away={away || undefined} aria-current={isOpen || undefined} onClick={() => onOpen(isOpen ? openPort! : ports[0]!)} className={cn('computer-columns size-full rounded-panel text-left', FOCUS)}>
                <span className="[grid-area:sign]"><HolderSign app={app} isMacos={isMacos} /></span>
                <span title={name} className="truncate text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [grid-column:name] [grid-row:1] @min-[860px]/list:max-w-37">{name}</span>
                <span title={ports.join(', ')} className={cn(PORT_FACE, 'flex text-[color:var(--color-text-secondary)] [grid-column:name/cores] [grid-row:1] @min-[860px]/list:pl-37 @max-[860px]/list:[grid-row:2]')}>
                  {shown.map((port) => <span key={port} className={cn('w-16.5', port === openPort && 'text-[color:var(--color-text-primary)]')}>{port}</span>)}
                  {ports.length > SHOWN ? <span className="text-[color:var(--color-text-tertiary)]">{`+${ports.length - SHOWN}`}</span> : null}
                </span>
                {gb === null ? null : <span className={cn('justify-self-end text-body-lg leading-body-lg [grid-area:memory]', readsOneOrMore(gb) ? cn(EMPHASIS, 'text-[color:var(--color-text-primary)]') : 'text-[color:var(--color-text-tertiary)]')}>{gb.toFixed(1)}</span>}
                {gb === null || gb < NOTHING ? null : <span className="[grid-area:lane]"><i aria-hidden className="block h-3.5 min-w-0.5 rounded-micro" style={{ width: `${(gb / most) * 100}%`, background: isMacos ? 'var(--work-part-unheld)' : 'var(--work-unheld-body)' }} /></span>}
              </button>
            </li>
          );
        })}
      </Box>
    </>
  );
}
