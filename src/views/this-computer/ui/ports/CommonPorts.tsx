import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { SessionTile } from '@/widgets/work-monitor';

import { COMMON_PORTS, type CommonHolder } from '../../model/ports';
import { HEIGHTS, type CommonCell } from '../../model/ports-room';
import { Box, rowClass, Strip } from '../frame/Box';
import { HolderSign } from './HolderSign';
import { awayClass, FOCUS, PORT_FACE, useRowStop } from './row-parts';
import { useServerName } from './ServerRows';

function Holder({ holder }: Pick<CommonHolder, 'holder'>) {
  const t = useTranslations('thisComputer.ports');
  const nameOf = useServerName();
  if (holder.kind !== 'line') return <><HolderSign app={null} isMacos={false} /><span>{t(`cell.${holder.kind}`)}</span></>;
  const { line } = holder;
  const name = line.isAirplay ? t('airplayUses') : line.holder === 'macos' ? 'macOS' : nameOf(line);
  return (
    <>
      {line.session ? <SessionTile number={line.session.number} hue={line.session.hue} size={20} /> : <HolderSign app={line.app} isMacos={line.holder === 'macos'} />}
      <span title={name} className="max-w-44 truncate">{name}</span>
    </>
  );
}

/** The ports a server asks for first: the free ones, then who has the others. */
export function CommonPorts({ rows, from, openPort, isAway, onOpen }: { rows: readonly (readonly CommonCell[])[]; from: number; openPort: number | null; isAway: (ports: readonly number[], words: readonly (string | null)[]) => boolean; onOpen: (port: number) => void }) {
  const t = useTranslations('thisComputer.ports');
  const stopOf = useRowStop(COMMON_PORTS.map(String), COMMON_PORTS.find((port) => port === openPort)?.toString());
  return (
    <>
      <Strip label={t('common')} />
      <Box tone="sunk" rows={rows.length} heights={HEIGHTS.full.common} label={t('common')} testId="ports-common">
        {rows.map((row) => (
          <li key={row[0]!.key} className="flex min-h-0 flex-1">
            {row.map(({ key, holder, ports }) => {
              const away = isAway(ports, []);
              const isOpen = openPort !== null && ports.includes(openPort);
              return (
                <div key={key} data-testid="ports-common-cell" data-holder={key} className={cn(rowClass({ isOpen: isOpen && holder !== null }), 'flex items-center pl-5', row.length === 2 && 'max-w-1/2', awayClass(away))}>
                  <span className="flex flex-none items-center gap-2.5 whitespace-nowrap pr-3 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]" style={{ minWidth: from - 28 }}>{holder !== null ? <Holder holder={holder} /> : key === 'free' ? <><span>{t('freeCount')}</span><span className="text-body text-[color:var(--color-text-tertiary)]">{ports.length}</span></> : null}</span>
                  {ports.map((port) => (
                    <button key={port} type="button" {...stopOf(String(port))} data-away={away || undefined} data-testid="ports-common-port" data-port={port} aria-current={port === openPort || undefined} onClick={() => onOpen(port)}
                      className={cn(PORT_FACE, FOCUS, 'grid h-6 w-14 flex-none place-items-center rounded-chip', port === openPort ? 'bg-[color:var(--color-text-primary)] text-[color:var(--color-text-on-accent)]' : 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)]')}>{port}</button>
                  ))}
                </div>
              );
            })}
          </li>
        ))}
      </Box>
    </>
  );
}
