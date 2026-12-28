import type { ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import type { ChatAgentEntry } from '../../model/chat-agents';
import type { AgentInstall } from '../../model/use-agent-installs';
import { UNLISTED, useConnectTitle } from '../../model/use-connect-title';
import { markOf } from '../agent-actions';

/**
 * Every agent that is neither on this computer nor one a chat opens for, a line each and none folded away, then the line for
 * one the list does not hold. A press leads to the sheet that installs or connects it.
 */
export function OtherAgents({ agents, noMatchFor, installs, finding, onOpen }: {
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
  const stateOf = (id: string): { word: string; failed: boolean } | null => {
    const install = installs.get(id);
    if (install?.is === 'installing' || (install?.is === 'installed' && finding)) return { word: t('chat.cell.installing'), failed: false };
    // Node.js is asked for before anything was tried, so that is no failure.
    return install?.is === 'failed' && !install.needsNode ? { word: t('chat.cell.failed'), failed: true } : null;
  };
  return (
    <section aria-label={heading} className="min-w-0">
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
      {/*
        * 13rem holds the longest name with its mark, 15rem gives a wide page six columns and not seven. Each line's ground
        * reaches 12px past its words, so the list starts that much before them.
        */}
      <ul data-testid="agents-not-here" className="grid auto-rows-[2.5rem] grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] px-3 @[90rem]/page:auto-rows-[3rem] @[90rem]/page:grid-cols-[repeat(auto-fill,minmax(15rem,1fr))]">
        {agents.map((entry) => (
          <li key={entry.id} className="min-w-0">
            <OtherAgent id={entry.id} name={entry.label} title={titleOf(entry)} state={stateOf(entry.id)} onOpen={onOpen}>
              <MakerMark src={markOf(entry.runtime, entry.client).icon} size="line" ink="tertiary" />
            </OtherAgent>
          </li>
        ))}
        <li className="min-w-0">
          <OtherAgent id={UNLISTED} name={t('chat.unlisted')} title={titleOf(null)} state={null} onOpen={onOpen}>
            <Plus aria-hidden size={20} strokeWidth={1.5} className="shrink-0 text-[color:var(--color-text-tertiary)]" />
          </OtherAgent>
        </li>
      </ul>
    </section>
  );
}

function OtherAgent({ id, name, title, state, onOpen, children }: {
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
      className="flex size-full items-center gap-3 rounded-chip px-3 text-left text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:bg-[color:var(--color-panel)] hover:text-[color:var(--color-text-primary)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[color:var(--color-indigo-focus-ring)]"
    >
      {children}
      <span title={name} className="min-w-0 truncate">{name}</span>
      {state ? <span className={cn('shrink-0 text-label leading-label', state.failed ? 'text-[color:var(--color-status-warning)]' : 'text-[color:var(--color-text-tertiary)]')}>{state.word}</span> : null}
    </button>
  );
}
