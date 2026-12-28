import type { CSSProperties, ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import type { ChatAgentEntry } from '../../model/chat-agents';
import type { AgentInstall } from '../../model/use-agent-installs';
import { UNLISTED, useConnectTitle } from '../../model/use-connect-title';
import { wallShapeOf } from '../../model/wall-shape';
import { markOf } from '../agent-actions';

const WALL =
  'grid auto-rows-[minmax(6rem,1fr)] grid-cols-3 max-h-[calc(var(--rows)*8.125rem-0.125rem)] [--last:var(--last-3)] [--rows:var(--rows-3)] @[54rem]/page:grid-cols-6 @[54rem]/page:[--last:var(--last-6)] @[54rem]/page:[--rows:var(--rows-6)] @[80rem]/page:grid-cols-9 @[80rem]/page:[--last:var(--last-9)] @[80rem]/page:[--rows:var(--rows-9)] @[97.5rem]/page:grid-cols-11 @[97.5rem]/page:[--last:var(--last-11)] @[97.5rem]/page:[--rows:var(--rows-11)]';

/**
 * Every agent that is neither on this computer nor one a chat opens for, a tile each and none folded away, then the tile for
 * one the list does not hold. A press leads to the sheet that installs or connects it.
 */
export function AgentWall({ agents, noMatchFor, installs, finding, onOpen }: {
  /** The ones the name typed above keeps in view. */
  agents: readonly ChatAgentEntry[];
  /** That name, where no agent on the page has it. */
  noMatchFor: string | null;
  installs: ReadonlyMap<string, AgentInstall>;
  finding: boolean;
  onOpen: (id: string) => void;
}) {
  const t = useTranslations('agents');
  const titleOf = useConnectTitle();
  const heading = t('chat.others', { count: agents.length });
  const { isFew, byColumns } = wallShapeOf(agents.length);
  const shape = {
    '--rows-3': byColumns[3].rows, '--last-3': byColumns[3].lastSpan,
    '--rows-6': byColumns[6].rows, '--last-6': byColumns[6].lastSpan,
    '--rows-9': byColumns[9].rows, '--last-9': byColumns[9].lastSpan,
    '--rows-11': byColumns[11].rows, '--last-11': byColumns[11].lastSpan,
  } as CSSProperties;
  const stateOf = (id: string): { word: string; failed: boolean } | null => {
    const install = installs.get(id);
    if (install?.is === 'installing' || (install?.is === 'installed' && finding)) return { word: t('chat.cell.installing'), failed: false };
    // Node.js is asked for before anything was tried, so that is no failure.
    return install?.is === 'failed' && !install.needsNode ? { word: t('chat.cell.failed'), failed: true } : null;
  };
  return (
    <section aria-label={heading} className="grid min-w-0 flex-1 grid-rows-[auto_1fr]">
      {agents.length > 0 ? (
        <header className="flex items-baseline gap-3 px-6 pb-3">
          <h2 className="shrink-0 text-title leading-title font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]">{heading}</h2>
          <p className="min-w-0 text-body leading-body break-keep text-[color:var(--color-text-tertiary)]">{t('chat.pickFirst')}</p>
        </header>
      ) : (
        <p role="status" className={cn('px-6 text-body leading-body text-[color:var(--color-text-secondary)]', noMatchFor !== null && 'pb-3')}>
          {noMatchFor === null ? null : t('board.shelf.none', { query: noMatchFor })}
        </p>
      )}
      <ul data-testid="agents-not-here" style={shape} className={cn('gap-0.5 overflow-clip rounded-panel', isFew ? 'flex h-24 w-max *:w-43' : WALL)}>
        {agents.map((entry) => (
          <li key={entry.id} className="min-w-0">
            <Tile id={entry.id} name={entry.label} title={titleOf(entry)} state={stateOf(entry.id)} onOpen={onOpen}>
              <MakerMark src={markOf(entry.runtime, entry.client).icon} ink="current" />
            </Tile>
          </li>
        ))}
        <li className={cn('min-w-0 overflow-clip rounded-br-panel', !isFew && 'col-[span_var(--last)]')}>
          <Tile id={UNLISTED} name={t('chat.unlisted')} title={titleOf(null)} state={null} onOpen={onOpen}>
            <Plus aria-hidden size={24} strokeWidth={1.5} className="h-8" />
          </Tile>
        </li>
      </ul>
    </section>
  );
}

function Tile({ id, name, title, state, onOpen, children }: {
  id: string;
  name: string;
  /** What the press leads to. */
  title: string;
  state: { word: string; failed: boolean } | null;
  onOpen: (id: string) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={state ? `${title}, ${state.word}` : title}
      data-testid={`agents-chat-row-${id}`}
      onClick={() => onOpen(id)}
      className="grid size-full content-center justify-items-center bg-[color:var(--color-panel)] px-1 pt-3 text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-frame)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--color-indigo-focus-ring)]"
    >
      {children}
      <span title={name} className="mt-1.5 max-w-full truncate">{name}</span>
      {/* Its line stands without a word too, so that an install moves nothing. */}
      <span className={cn('flex h-4.5 items-center text-label leading-label', state?.failed ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]')}>{state?.word}</span>
    </button>
  );
}
