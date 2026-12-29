import { Plug } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { sessionColour, type PortLine } from '@/widgets/work-monitor';

import { appGroupsOf, inTabOrder } from '../../model/ports';
import { HolderSign } from '../ports/HolderSign';
import { PRESS, SLIDE } from './Columns';

const NARROW = 360;
const CHIP = 66;
const ICON = 44;
const GAP = 6;
const PADDING = 40;

/** Who listens, as one small picture; the whole of it leads to the ports. */
export function PortsDoor({ lines, at, onOpen }: { lines: readonly PortLine[]; at: { left: number; top: number; width: number; height: number }; onOpen: () => void }) {
  const t = useTranslations('workStatus.resources');
  const count = new Set(lines.flatMap(({ ports }) => ports)).size;
  const isNarrow = at.width < NARROW;
  const servers = inTabOrder(lines.filter(({ isServer }) => isServer));
  const room = at.width - PADDING;
  const shown = servers.slice(0, isNarrow ? 2 : Math.max(0, Math.floor((room + GAP) / (CHIP + GAP))));
  const icons = Math.floor((room - shown.length * (CHIP + GAP) + GAP) / (ICON + GAP));
  const apps = appGroupsOf(lines).slice(0, Math.max(0, isNarrow ? Math.min(1, icons) : icons));
  return (
    <button type="button" data-testid="computer-ports-door" onClick={onOpen} style={at}
      className={cn('group/door absolute flex flex-col justify-between gap-2 overflow-hidden rounded-card bg-[color:var(--color-elevated)] px-5 pb-5 pt-3.5 text-left', SLIDE, PRESS)}>
      <span aria-hidden className="absolute inset-0 transition-colors duration-[var(--motion-fast)] group-hover/door:bg-[color:var(--color-overlay-1)] group-active/door:bg-[color:var(--color-overlay-2)]" />
      <span className="relative flex h-7 items-center gap-2 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]"><Plug aria-hidden className="size-4.5" />{t('ports')} {count}</span>
      <span aria-hidden className="relative flex h-11 min-h-4 items-center gap-1.5">
        {shown.map(({ key, ports, session }) => (
          <span key={key} className="grid h-full flex-none place-items-center rounded-chip bg-[color:var(--work-part-unheld)] font-mono text-[color:var(--color-text-primary)]" style={{ width: CHIP, background: session ? `color-mix(in srgb, ${sessionColour(session.hue)} var(--work-part-tint), var(--color-elevated))` : undefined }}>{ports[0]}</span>
        ))}
        {apps.map(({ key, app, isMacos, name }) => <span key={key} title={name ?? 'macOS'}><HolderSign app={app} isMacos={isMacos} size="large" /></span>)}
      </span>
    </button>
  );
}
