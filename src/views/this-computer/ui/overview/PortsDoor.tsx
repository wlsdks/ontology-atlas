import { Plug } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { sessionColour, type PortLine } from '@/widgets/work-monitor';

import { appGroupsOf, inTabOrder, packedRows } from '../../model/ports';
import { HolderSign } from '../ports/HolderSign';
import { PRESS, SLIDE } from './Columns';

const CHIP = 66;
/** The least height of a row too: tiles grow to fill the box. */
const ICON = 44;
const GAP = 6;
const PADDING = 40;
/** The name of the box with the space around it. */
const HEAD = 70;
const MOST_ROWS = 3;

/** Who listens, as one small picture; the whole of it leads to the ports. */
export function PortsDoor({ lines, at, onOpen }: { lines: readonly PortLine[]; at: { left: number; top: number; width: number; height: number }; onOpen: () => void }) {
  const t = useTranslations('workStatus.resources');
  const count = new Set(lines.flatMap(({ ports }) => ports)).size;
  const servers = inTabOrder(lines.filter(({ isServer }) => isServer));
  const rows = Math.min(MOST_ROWS, Math.max(1, Math.floor((at.height - HEAD + GAP) / (ICON + GAP))));
  const packed = packedRows({ items: servers, width: CHIP }, { items: appGroupsOf(lines), width: ICON }, { width: at.width - PADDING, gap: GAP, rows });
  return (
    <button type="button" data-testid="computer-ports-door" onClick={onOpen} style={at}
      className={cn('group/door absolute flex flex-col justify-between gap-2 overflow-hidden rounded-card bg-[color:var(--color-elevated)] px-5 pb-5 pt-3.5 text-left', SLIDE, PRESS)}>
      <span aria-hidden className="absolute inset-0 transition-colors duration-[var(--motion-fast)] group-hover/door:bg-[color:var(--color-overlay-1)] group-active/door:bg-[color:var(--color-overlay-2)]" />
      <span className="relative flex h-7 items-center gap-2 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]"><Plug aria-hidden className="size-4.5" />{t('ports')} {count}</span>
      <span aria-hidden className="relative flex min-h-4 flex-1 flex-col gap-1.5">
        {packed.map(({ wide, slim }, row) => (
          <span key={row} className="flex min-h-0 flex-1 gap-1.5">
            {wide.map(({ key, ports, session }) => (
              <span key={key} className="grid flex-1 place-items-center rounded-chip bg-[color:var(--work-part-unheld)] font-mono text-[color:var(--color-text-primary)]" style={{ background: session ? `color-mix(in srgb, ${sessionColour(session.hue)} var(--work-part-tint), var(--color-elevated))` : undefined }}>{ports[0]}</span>
            ))}
            {slim.map(({ key, app, isMacos, name }) => <span key={key} title={name ?? 'macOS'} className="grid flex-1 place-items-center rounded-chip bg-[color:var(--color-overlay-1)]"><HolderSign app={app} isMacos={isMacos} size="large" /></span>)}
          </span>
        ))}
      </span>
    </button>
  );
}
