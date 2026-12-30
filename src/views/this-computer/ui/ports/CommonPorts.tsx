import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { SessionTile } from '@/widgets/work-monitor';

import { COMMON_PORTS, commonOf, type CommonHolder, type PortFact } from '../../model/ports';
import { Box, rowClass, Strip } from '../frame/Box';
import { HolderSign } from './HolderSign';
import { awayClass, FOCUS, PORT_FACE, useRowStop } from './row-parts';
import { useServerName } from './ServerRows';

const HEIGHTS = { least: 32, most: 44 };
const NUMBER = 56;
/** Where the numbers begin, in a line with the ports of the apps under them; nearer where that leaves too little. */
const FROM = { wide: 198, near: 120 } as const;
const END = 8;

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
export function CommonPorts({ factOf, openPort, isAway, onOpen, width, isFolded }: { factOf: (port: number) => PortFact; openPort: number | null; isAway: (ports: readonly number[], words: readonly (string | null)[]) => boolean; onOpen: (port: number) => void; width: number; isFolded: boolean }) {
  const t = useTranslations('thisComputer.ports');
  const stopOf = useRowStop(COMMON_PORTS.map(String), COMMON_PORTS.find((port) => port === openPort)?.toString());
  const { free, untried, held } = commonOf(factOf);
  const half = isFolded ? width : width / 2;
  const from = FROM.wide + free.length * NUMBER + END <= half ? FROM.wide : FROM.near;
  const cells = [
    ...(untried.length > 0 ? [{ key: 'untried', sign: null, ports: untried }] : []),
    ...(free.length > 0 ? [{ key: 'free', sign: <><span>{t('freeCount')}</span><span className="text-body text-[color:var(--color-text-tertiary)]">{free.length}</span></>, ports: free }] : []),
    ...held.map(({ key, holder, ports }) => ({ key, sign: <Holder holder={holder} />, ports })),
  ];
  const rows: (typeof cells)[] = [];
  let left = 0;
  for (const cell of cells) {
    const isWide = from + cell.ports.length * NUMBER + END > half;
    if (isFolded || isWide || left < 1) {
      rows.push([cell]);
      left = isFolded || isWide ? 0 : 1;
    } else {
      rows.at(-1)!.push(cell);
      left = 0;
    }
  }
  return (
    <>
      <Strip label={t('common')} />
      <Box tone="sunk" rows={rows.length} heights={HEIGHTS} label={t('common')} testId="ports-common">
        {rows.map((row) => (
          <li key={row[0]!.key} className="flex min-h-0 flex-1">
            {row.map(({ key, sign, ports }) => {
              const away = isAway(ports, []);
              const isOpen = openPort !== null && ports.includes(openPort);
              return (
                <div key={key} data-testid="ports-common-cell" data-holder={key} className={cn(rowClass({ isOpen: isOpen && key !== 'free' && key !== 'untried' }), 'flex items-center pl-5', row.length === 2 && 'max-w-1/2', awayClass(away))}>
                  <span className="flex flex-none items-center gap-2.5 whitespace-nowrap pr-3 text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]" style={{ minWidth: from - 28 }}>{sign}</span>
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
