import { Cpu, KeyRound, Plug, SquareTerminal, type LucideIcon } from 'lucide-react';

import { cn } from '@/shared/lib/cn';

import { badgeClass } from '../badge-class';
import { controlClass } from '../control-class';
import { ICON_SIZE } from '../tokens/icon-size';

/**
 * Who answers in a dock. The tile's shape carries the kind without colour: a circle is a coding
 * agent, a rounded square a model reached with a key or on a local server, a dashed square nothing.
 */
export type AgentConnectionKind = 'program' | 'key' | 'local' | 'none';

const TILE: Record<AgentConnectionKind, { glyph: LucideIcon; className: string }> = {
  program: { glyph: SquareTerminal, className: 'rounded-full' },
  key: { glyph: KeyRound, className: 'rounded-chip' },
  local: { glyph: Cpu, className: 'rounded-chip' },
  none: {
    glyph: Plug,
    className: 'rounded-chip border-dashed bg-transparent text-[color:var(--color-text-quaternary)]',
  },
};

/** The badge repeats the tile's glyph only where the glyph names the access: a key, a local server. */
const BADGE_GLYPH: Partial<Record<AgentConnectionKind, LucideIcon>> = { key: KeyRound, local: Cpu };

/** Who stands for the panel while it is hidden. */
export interface AgentDockHost {
  name: string;
  foldLabel: string;
  onFold: () => void;
}

export function AgentConnectionIdentity({
  kind,
  label,
  name,
  model = null,
  badge = null,
  note,
  log = null,
}: {
  kind: AgentConnectionKind;
  /** The block's accessible name. */
  label: string;
  name: string;
  /** Shown only when the app knows it; it truncates before the name and never the badge. */
  model?: string | null;
  badge?: string | null;
  /** Where what the agent reads goes, in one or two lines. */
  note: string;
  log?: { label: string; onOpen: () => void } | null;
}) {
  const tile = TILE[kind];
  const Glyph = tile.glyph;
  const BadgeGlyph = BADGE_GLYPH[kind];
  return (
    <section
      aria-label={label}
      data-testid="agent-connection-identity"
      data-connection-kind={kind}
      className="shrink-0 border-b border-[color:var(--color-divider)] pb-3"
    >
      {/* Keyed on the kind, so a change of connection reads as one short swap. */}
      <div key={kind} className="agent-panel-stage-swap grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1">
        <span
          aria-hidden
          data-connection-tile={kind}
          className={cn(
            'flex size-7 items-center justify-center border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)]',
            tile.className,
          )}
        >
          <Glyph size={ICON_SIZE.md} aria-hidden />
        </span>
        <p className="flex min-w-0 items-baseline gap-2">
          <span
            data-testid="agent-connection-name"
            className="min-w-0 truncate text-body font-[var(--font-weight-emphasis)] leading-body text-[color:var(--color-text-primary)]"
          >
            {name}
          </span>
          {model ? (
            <span
              data-testid="agent-connection-model"
              className="min-w-0 shrink-[9999] truncate font-mono text-label leading-label text-[color:var(--color-text-tertiary)]"
            >
              {model}
            </span>
          ) : null}
        </p>
        {badge ? (
          <span
            data-testid="agent-connection-badge"
            className={badgeClass({
              shape: 'micro',
              className:
                'inline-flex shrink-0 items-center gap-1 whitespace-nowrap bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)]',
            })}
          >
            {BadgeGlyph ? <BadgeGlyph size={ICON_SIZE.sm} aria-hidden /> : null}
            {badge}
          </span>
        ) : (
          <span aria-hidden />
        )}
        <p
          data-testid="agent-connection-note"
          className="col-start-2 break-keep text-label leading-label tracking-label text-[color:var(--color-text-tertiary)]"
        >
          {note}
        </p>
        {log ? (
          <button
            type="button"
            data-testid="agent-connection-log"
            onClick={log.onOpen}
            className={controlClass({
              shape: 'link',
              size: 'sm',
              tone: 'accent',
              hoverInk: 'strong',
              className: 'col-start-3 self-start justify-self-end',
            })}
          >
            {log.label}
          </button>
        ) : null}
      </div>
    </section>
  );
}
