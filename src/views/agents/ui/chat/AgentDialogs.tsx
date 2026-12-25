import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Dialog } from '@/shared/ui';
import { TextPress, textPressClass } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { ExternalLink } from '../agent-actions';
import type { useCheckOf } from './detail-parts';

/** A sheet of reading about one agent over the page: its title, and Close beside it. */
export function AgentDialog({ open, title, testId, onClose, children }: { open: boolean; title: string; testId: string; onClose: () => void; children: ReactNode }) {
  const t = useTranslations('agents.chat');
  const titleId = useId();
  return (
    <Dialog open={open} onClose={onClose} size="md" labelledBy={titleId} testId={testId} initialFocus="container" className="max-h-[calc(100dvh-4rem)] overflow-y-auto px-6 py-5">
      <div className="flex items-baseline justify-between gap-6">
        <h2 id={titleId} className="min-w-0 text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h2>
        <TextPress data-testid={`${testId}-close`} onClick={onClose}>{t('close')}</TextPress>
      </div>
      {children}
    </Dialog>
  );
}

const RULE = 'border-t border-[color:var(--color-divider)] pt-4';

/** What an agent is, as detection read it, and the presses that are not needed every day. */
export function DetailsDialog({ entry, open, remove, toMcp, onClose }: {
  entry: ChatAgentEntry;
  open: boolean;
  remove?: ReactNode;
  /** For an agent without a chat here: the way to its MCP page, or null where Atlas writes no file for it. */
  toMcp?: ReactNode;
  onClose: () => void;
}) {
  const t = useTranslations('agents.chat');
  const tFacts = useTranslations('agents.chat.facts');
  const tRuntimes = useTranslations('nav.settingsMenu.runtimes');
  const { runtime, chats } = entry;
  // The registry writes an SPDX name, which is the same in every language, or this one plain word.
  const license = runtime.license?.toLowerCase() === 'proprietary' ? tFacts('proprietary') : runtime.license;
  const rows = [
    { key: 'program', value: runtime.cliPath ?? tFacts('notFound'), mono: runtime.cliPath !== null },
    { key: 'adapter', value: runtime.adapterPackage, mono: true },
    { key: 'guard', value: tFacts(chats ? 'guardOn' : 'guardOff'), mono: false },
    { key: 'license', value: license, mono: false },
    { key: 'verified', value: runtime.verified ? null : tFacts('verifiedNo'), mono: false },
  ] as const;
  return (
    <AgentDialog open={open} title={chats ? t('detailsOf', { agent: entry.label }) : entry.label} testId="agents-details" onClose={onClose}>
      {chats ? null : (
        <div className="mt-2 grid gap-3 break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
          {/* The registry writes this line in English for every language; here it says what an unfamiliar name is. */}
          {runtime.description ? <p lang="en" data-testid="agents-chat-description">{runtime.description}</p> : null}
          <p>{t('noChat')} {toMcp ? t('noChatMcp') : t('mcpNone')}</p>
        </div>
      )}
      <dl data-testid="agents-chat-facts" className={cn('mt-5 grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] gap-y-2', !chats && RULE)}>
        {rows.map((row) => row.value === null ? null : (
          <div key={row.key} data-fact={row.key} className="col-span-2 grid grid-cols-subgrid items-baseline">
            <dt className="text-body leading-body text-[color:var(--color-text-tertiary)]">{tFacts(row.key)}</dt>
            <dd className={cn('min-w-0 [overflow-wrap:anywhere] leading-body text-[color:var(--color-text-secondary)]', row.mono ? 'font-mono text-label' : 'text-body')}>{row.value}</dd>
          </div>
        ))}
      </dl>
      {/*
        Starting a chat makes a folder for the agent and links Codex's own credential file into it
        (`link_credentials`, `src-tauri/crates/agent-hosting/src/acp/isolation.rs`), so the screen a chat starts from says so.
      */}
      {chats ? (
        <p data-testid="app-settings-runtimes-disk-note" className={cn('mt-5 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]', RULE)}>
          {tRuntimes('diskNote')}
        </p>
      ) : null}
      <div className="mt-5 flex min-w-0 flex-wrap items-baseline gap-x-6 gap-y-2 empty:hidden">
        {toMcp}
        {runtime.website ? <ExternalLink href={runtime.website} className={textPressClass()}>{t('website')}</ExternalLink> : null}
        {remove ? <span className="ml-auto">{remove}</span> : null}
      </div>
    </AgentDialog>
  );
}

/** What the connection check of a chat finds, and the presses it leads to. */
export function CheckDialog({ entry, doctor, open, onClose }: { entry: ChatAgentEntry; doctor: ReturnType<typeof useCheckOf>; open: boolean; onClose: () => void }) {
  const t = useTranslations('agents.chat');
  const tDoctor = useTranslations('acpChat.doctor');
  return (
    <AgentDialog open={open} title={t('checkOf', { agent: entry.label })} testId="agents-check" onClose={onClose}>
      {/* A finding's dot hangs in the middle of the sheet's own margin. */}
      <div className="mt-4 min-w-0 [&_[data-attention-dot]]:-left-5">
        {doctor.result ?? <p role="status" className="text-body leading-body text-[color:var(--color-text-secondary)]">{doctor.scanning ? tDoctor('scanning') : null}</p>}
      </div>
      <div className={cn('mt-5 grid gap-4', RULE)}>
        {doctor.resetNote ? <p data-testid="agent-doctor-reset-note" className="break-keep text-pretty text-body leading-prose text-[color:var(--color-text-tertiary)]">{doctor.resetNote}</p> : null}
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-6 gap-y-2">{doctor.scanButton}</div>
      </div>
    </AgentDialog>
  );
}
