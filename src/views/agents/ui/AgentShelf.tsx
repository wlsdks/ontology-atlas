import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'use-intl';

import { useAgentDoctor } from '@/features/acp-doctor';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { cn } from '@/shared/lib/cn';
import { Chip, Surface } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import { Input } from '@/shared/ui/fields/input';
import { TermHint } from '@/shared/ui/hints/term-hint';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';

import { chatLaneOf, matchesShelfQuery } from '../model/agent-paths';

const CHIP_MARK = '[&_[data-vendor-mark]]:size-6 [&_[data-vendor-mark-ink]]:size-4';

/**
 * Agents not on this computer, as one shelf of small marks rather than a catalogue of rows: none
 * of them reaches the folder, so none is drawn on the board. A press opens that agent's install
 * detail; opening another closes the first. Below 1280px the shelf shows the featured names and
 * "Show all".
 */
export function AgentShelf({
  agents,
  featured,
  loginChecked,
  onRuntimesChanged,
}: {
  agents: readonly AcpRuntimeStatus[];
  featured: number;
  loginChecked: boolean;
  onRuntimesChanged: () => void;
}) {
  const t = useTranslations('agents.board');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const shown = agents.filter((agent) => matchesShelfQuery(agent, query));
  const searching = query.trim().length > 0;
  return (
    <section data-testid="agents-shelf" aria-labelledby="agents-shelf-heading" className="grid min-w-0 content-start gap-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <h2 id="agents-shelf-heading" className="text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          {t('shelf.title')}
        </h2>
        <span className="text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)]">{agents.length}</span>
        {/* The shelf is the ACP registry: every agent on it would talk to the app over that protocol. */}
        <TermHint term="acp" />
        <Input
          aria-label={t('shelf.search')}
          size="sm"
          type="search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder={t('shelf.search')}
          data-testid="agents-shelf-search"
          onChange={(event) => setQuery(event.target.value)}
          className="ml-auto w-44 xl:w-56"
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-label leading-label text-[color:var(--color-text-tertiary)]">{t('shelf.none', { query: query.trim() })}</p>
      ) : (
        <ul className="flex min-w-0 flex-wrap gap-1.5">
          {shown.map((agent, index) => (
            <ShelfChip
              key={agent.id}
              agent={agent}
              /* Below 1280px only the featured names show until "Show all"; a search shows every match. */
              folded={!searching && !showAll && index >= featured}
              open={openId === agent.id}
              loginChecked={loginChecked}
              onToggle={(next) => setOpenId(next ? agent.id : null)}
              onRuntimesChanged={onRuntimesChanged}
            />
          ))}
          {!searching && agents.length > featured ? (
            <li className="xl:hidden">
              <button
                type="button"
                aria-expanded={showAll}
                onClick={() => setShowAll((value) => !value)}
                className={controlClass({ shape: 'chip', size: 'md', tone: 'strong', hoverSurface: 'lift', className: 'border-[color:var(--color-border-strong)]' })}
              >
                {showAll ? t('shelf.showFewer') : t('shelf.showAll', { count: agents.length })}
              </button>
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}

function ShelfChip({
  agent,
  folded,
  open,
  loginChecked,
  onToggle,
  onRuntimesChanged,
}: {
  agent: AcpRuntimeStatus;
  folded: boolean;
  open: boolean;
  loginChecked: boolean;
  onToggle: (open: boolean) => void;
  onRuntimesChanged: () => void;
}) {
  const containerRef = useRef<HTMLLIElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const lane = chatLaneOf(agent, loginChecked);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) onToggle(false);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [open, onToggle]);

  const onKeyDown = (event: KeyboardEvent<HTMLLIElement>) => {
    if (!open || event.key !== 'Escape') return;
    event.stopPropagation();
    onToggle(false);
    triggerRef.current?.focus();
  };

  return (
    <li ref={containerRef} className={cn('relative', folded && 'max-xl:hidden')} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        data-testid={`agents-shelf-chip-${agent.id}`}
        aria-expanded={open}
        aria-controls={`agents-shelf-detail-${agent.id}`}
        onClick={() => onToggle(!open)}
        className={controlClass({
          shape: 'chip',
          size: 'md',
          tone: 'secondary',
          hoverInk: 'strong',
          hoverSurface: 'lift',
          active: open,
          className: cn('group gap-2 bg-[color:var(--color-overlay-1)] pl-1', CHIP_MARK),
        })}
      >
        <span className="flex opacity-70 grayscale transition-[opacity,filter] group-hover:opacity-100 group-hover:grayscale-0 group-focus-visible:opacity-100 group-focus-visible:grayscale-0">
          <VendorMark src={agent.icon} ink={agent.brandInk} />
        </span>
        {agent.label}
      </button>
      {open ? <ShelfDetail agent={agent} lane={lane} onRuntimesChanged={onRuntimesChanged} /> : null}
    </li>
  );
}

/** The install detail for one shelf agent: what it is, its state, and the one next step there is. */
function ShelfDetail({
  agent,
  lane,
  onRuntimesChanged,
}: {
  agent: AcpRuntimeStatus;
  lane: ReturnType<typeof chatLaneOf>;
  onRuntimesChanged: () => void;
}) {
  const t = useTranslations('agents.board');
  const doctor = useAgentDoctor(agent.id, onRuntimesChanged);
  return (
    <Surface
      open
      origin="top left"
      role="group"
      id={`agents-shelf-detail-${agent.id}`}
      aria-label={agent.label}
      data-testid="agents-shelf-detail"
      {...transientSurface('anchored')}
      className="absolute top-full left-0 z-10 mt-1.5 grid w-72 gap-2 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] p-3 shadow-[var(--shadow-elevation-2)]"
    >
      <p className="text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{agent.label}</p>
      {agent.description ? (
        <p className="line-clamp-2 text-label leading-label text-[color:var(--color-text-tertiary)]">{agent.description}</p>
      ) : null}
      <p className="text-label leading-label text-[color:var(--color-text-secondary)]">{t(`chat.${lane.reason}`)}</p>
      <div className="flex flex-wrap items-center gap-2">
        {lane.action === 'install' ? (
          <Chip size="sm" tone="secondary" hoverInk="strong" disabled={doctor.scanning} onClick={() => void doctor.scan()}>
            {t('chatAction.install')}
          </Chip>
        ) : null}
        {agent.website ? (
          <a
            href={agent.website}
            target="_blank"
            rel="noopener noreferrer"
            className={controlClass({ shape: 'chip', size: 'sm', tone: 'secondary', hoverInk: 'strong' })}
          >
            <span aria-hidden data-external-link-marker>
              ↗
            </span>
            {t('chatAction.installGuide')}
          </a>
        ) : null}
      </div>
      {doctor.result}
    </Surface>
  );
}
