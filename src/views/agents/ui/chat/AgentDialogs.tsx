import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Dialog } from '@/shared/ui';
import { TextPress, textPressClass } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { ExternalLink } from '../agent-actions';

/** A sheet about one agent over the page: its title, and Close beside it. */
export function AgentDialog({ open, title, mark, testId, onClose, onExited, className, children }: { open: boolean; title: string; mark?: ReactNode; testId: string; onClose: () => void; onExited?: () => void; className?: string; children: ReactNode }) {
  const t = useTranslations('agents.chat');
  const titleId = useId();
  return (
    <Dialog open={open} onClose={onClose} onExited={onExited} size="md" labelledBy={titleId} testId={testId} initialFocus="container" className={cn('max-h-[calc(100dvh-4rem)] overflow-y-auto px-6 py-5', className)}>
      <div className="flex items-center justify-between gap-6">
        <h2 id={titleId} className="flex min-w-0 items-center gap-3 text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{mark}{title}</h2>
        <TextPress data-testid={`${testId}-close`} onClick={onClose}>{t('close')}</TextPress>
      </div>
      {children}
    </Dialog>
  );
}

const RULE = 'border-t border-[color:var(--color-divider)] pt-4';

/** What an agent no chat opens for here is, as detection read it. */
export function DetailsDialog({ entry, open, onClose }: {
  entry: ChatAgentEntry;
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations('agents.chat');
  const tFacts = useTranslations('agents.chat.facts');
  const { runtime } = entry;
  // The registry writes an SPDX name, which is the same in every language, or this one plain word.
  const license = runtime.license?.toLowerCase() === 'proprietary' ? tFacts('proprietary') : runtime.license;
  const rows = [
    { key: 'program', value: runtime.cliPath ?? tFacts('notFound'), mono: runtime.cliPath !== null },
    { key: 'license', value: license, mono: false },
  ] as const;
  return (
    <AgentDialog open={open} title={entry.label} testId="agents-details" onClose={onClose}>
      {/* The registry writes this line in English for every language; here it says what an unfamiliar name is. */}
      {runtime.description ? (
        <p lang="en" data-testid="agents-chat-description" className="mt-2 break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">{runtime.description}</p>
      ) : null}
      <dl data-testid="agents-chat-facts" className={cn('mt-5 grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] gap-y-2', RULE)}>
        {rows.map((row) => row.value === null ? null : (
          <div key={row.key} data-fact={row.key} className="col-span-2 grid grid-cols-subgrid items-baseline">
            <dt className="text-body leading-body text-[color:var(--color-text-tertiary)]">{tFacts(row.key)}</dt>
            <dd className={cn('min-w-0 [overflow-wrap:anywhere] leading-body text-[color:var(--color-text-secondary)]', row.mono ? 'font-mono text-label' : 'text-body')}>{row.value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 flex min-w-0 flex-wrap items-baseline gap-x-6 gap-y-2 empty:hidden">
        {runtime.website ? <ExternalLink href={runtime.website} className={textPressClass()}>{t('website')}</ExternalLink> : null}
      </div>
    </AgentDialog>
  );
}
