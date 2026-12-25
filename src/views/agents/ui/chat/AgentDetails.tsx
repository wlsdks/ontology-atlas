import { useId, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { textPressClass } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { ExternalLink } from '../agent-actions';
import { PressLine, SheetSection } from './page-parts';

/**
 * What the agent is, as detection read it: closed, one line, where its program is; open, the connector it
 * runs through, whether the app's check guards it, and the presses that are not needed every day.
 */
export function AgentDetails({ entry, open, onOpenChange, website, check, remove, result, after }: {
  entry: ChatAgentEntry;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null where the row above already leads there. */
  website: string | null;
  check?: ReactNode;
  remove?: ReactNode;
  /** What the connection check found. */
  result?: ReactNode;
  /** What the last press here did; it stays readable while closed. */
  after?: ReactNode;
}) {
  const t = useTranslations('agents.chat');
  const tFacts = useTranslations('agents.chat.facts');
  const tRuntimes = useTranslations('nav.settingsMenu.runtimes');
  const bodyId = useId();
  const { runtime } = entry;
  // The registry writes an SPDX name, which is the same in every language, or this one plain word.
  const license = runtime.license?.toLowerCase() === 'proprietary' ? tFacts('proprietary') : runtime.license;
  const rows = [
    { key: 'adapter', value: runtime.adapterPackage, mono: true },
    { key: 'guard', value: tFacts(entry.chats ? 'guardOn' : 'guardOff'), mono: false },
    { key: 'license', value: license, mono: false },
    { key: 'verified', value: runtime.verified ? null : tFacts('verifiedNo'), mono: false },
  ] as const;
  return (
    <SheetSection title={t('details')} data-testid="agents-chat-facts">
      <button
        type="button"
        data-testid="agents-chat-details"
        aria-label={t('details')}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => onOpenChange(!open)}
        className="group flex min-h-9 w-full items-center gap-8 rounded-chip text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
      >
        <span data-fact="program" title={runtime.cliPath ?? undefined} className={cn('min-w-0 flex-1 truncate leading-body text-[color:var(--color-text-tertiary)]', runtime.cliPath ? 'font-mono text-label' : 'text-body')}>
          {runtime.cliPath ?? tFacts('notFound')}
        </span>
        <span aria-hidden className="flex size-6 shrink-0 translate-x-2 items-center justify-center text-[color:var(--color-text-tertiary)] transition-colors group-hover:text-[color:var(--color-text-primary)]">
          <ChevronDown size={ICON_SIZE.sm} className={cn('transition-transform duration-[var(--motion-fast)]', open && 'rotate-180')} />
        </span>
      </button>
      <div id={bodyId} hidden={!open} data-testid="agents-chat-details-body">
        {open ? (
          <>
            {/* The registry writes this line in English for every language; here it says what an unfamiliar name is. */}
            {!entry.chats && runtime.description ? (
              <p data-testid="agents-chat-description" lang="en" className="max-w-[var(--measure-prose)] pb-2 text-body leading-prose text-[color:var(--color-text-secondary)]">{runtime.description}</p>
            ) : null}
            <dl className="grid min-w-0 grid-cols-[5.25rem_minmax(0,1fr)]">
              {rows.map((row) => row.value === null ? null : (
                <div key={row.key} data-fact={row.key} className="col-span-2 grid min-h-7 grid-cols-subgrid items-baseline py-1">
                  <dt className="text-body leading-body text-[color:var(--color-text-tertiary)]">{tFacts(row.key)}</dt>
                  <dd className={cn('min-w-0 [overflow-wrap:anywhere] leading-body text-[color:var(--color-text-secondary)]', row.mono ? 'font-mono text-label' : 'text-body')}>{row.value}</dd>
                </div>
              ))}
            </dl>
            {/*
              Starting a chat makes a folder for the agent and links Codex's own credential file into it
              (`link_credentials`, `src-tauri/src/acp/isolation.rs`), so the screen a chat starts from says so.
            */}
            {entry.chats ? (
              <p data-testid="app-settings-runtimes-disk-note" className="max-w-[var(--measure-prose)] break-keep pt-3 text-label leading-prose text-[color:var(--color-text-tertiary)]">
                {tRuntimes('diskNote')}
              </p>
            ) : null}
            <PressLine className="mt-4 pb-2">
              {check}
              {website ? <ExternalLink href={website} className={textPressClass()}>{t('website')}</ExternalLink> : null}
              {remove}
            </PressLine>
            {result}
          </>
        ) : null}
      </div>
      {after ? <div className="grid min-w-0 gap-2 py-2">{after}</div> : null}
    </SheetSection>
  );
}
