import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { sessionColour, SessionTile } from '@/widgets/work-monitor';

import { COMMON_PORTS, type PortFact } from '../../model/ports';
import { HolderSign } from './HolderSign';

/** Everything but the holder of the typed port steps back. */
const PRESS = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]';

export const AWAY = 'opacity-32';
export const STEPS = 'transition-[opacity,background-color,color] duration-[var(--motion-fast)] motion-reduce:transition-none';
/** The part a typed number found. */
export const FOUND = 'bg-[color:var(--color-text-secondary)] text-[color:var(--frame-canvas)]';

function Holder({ fact }: { fact: PortFact }) {
  const t = useTranslations('thisComputer.ports');
  const tool = useTranslations('workStatus.load.tool');
  if (fact === null) return null;
  if (fact.kind !== 'held') return <span className="line-clamp-2 break-keep">{t(`cell.${fact.kind}`)}</span>;
  const { session, isServer, holder, app, name, folder, tool: kind } = fact.line;
  if (session) return <><SessionTile number={session.number} hue={session.hue} /><span className="truncate" title={session.name}>{session.name}</span></>;
  const words = holder === 'macos' ? 'macOS' : isServer ? (folder ?? tool(kind)) : (name ?? tool(kind));
  return <>{isServer ? null : <HolderSign app={app} isMacos={holder === 'macos'} size="row" />}<span className="truncate" title={words}>{words}</span></>;
}

/** The common ports, always the same eight in the same places. */
export function PortCells({ factOf, typed, perRow, onPick }: { factOf: (port: number) => PortFact; typed: number | null; perRow: 4 | 8; onPick: (port: number) => void }) {
  return (
    <ul data-testid="ports-common" className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }}>
      {COMMON_PORTS.map((port) => {
        const fact = factOf(port);
        const isTaken = fact !== null && fact.kind !== 'free' && fact.kind !== 'unsure';
        const session = fact?.kind === 'held' ? fact.line.session : null;
        const isFound = typed === port && isTaken;
        return (
          <li key={port}>
            <button type="button" data-testid="ports-common-port" data-port={port} data-state={fact?.kind ?? 'unread'} aria-pressed={typed === port} onClick={() => onPick(port)}
              className={cn('group/cell relative flex h-27 w-full flex-col items-start overflow-hidden rounded-chip px-4.5 pb-4 pt-4.5 text-left', STEPS, PRESS,
                isFound ? FOUND : isTaken ? 'bg-[color:var(--work-part-unheld)] text-[color:var(--color-text-primary)]' : 'bg-[color:var(--color-elevated)]', typed !== null && typed !== port && AWAY)}
              style={session && !isFound ? { background: `color-mix(in srgb, ${sessionColour(session.hue)} var(--work-part-tint), var(--color-elevated))` } : undefined}>
              <span aria-hidden className="absolute inset-0 transition-colors duration-[var(--motion-fast)] group-hover/cell:bg-[color:var(--color-overlay-1)] group-active/cell:bg-[color:var(--color-overlay-2)]" />
              <span className={cn('relative font-mono text-question leading-question', isTaken && 'font-[var(--font-weight-strong)]')}>{port}</span>
              <span className="relative mt-auto flex min-h-6 w-full items-center gap-2"><Holder fact={fact} /></span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
