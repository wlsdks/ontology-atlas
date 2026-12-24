import { useTranslations } from 'use-intl';
import type { SentLog } from '@/shared/contract/vault';
import { SENT_LOG_RELATIVE_PATH, type SentLogFailure } from '@/shared/lib/llm-connection/sent-log';
import { useRevealFailure } from '@/shared/lib/failures/reveal-failure';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { Chip } from '@/shared/ui/controls/controls';
import { useToast } from '@/shared/ui/toast/toast';
import { cn } from '@/shared/lib/cn';
import { SettingsGroupHeading } from '../settings-primitives';
import { auditPurposeLabel, auditScopeLabel, formatAuditTime } from './audit-labels';
import { ROW_CHIP } from './ModelRow';

/** The sent log: its newest requests, the count of all of them, and how many lines are in neither. */
export function AuditSection({
  log,
  vaultRootPath,
  error,
  retry,
}: {
  log: SentLog | null;
  vaultRootPath: string | null;
  error?: SentLogFailure | null;
  retry: () => void;
}) {
  const t = useTranslations('agents.models');
  const tBriefing = useTranslations('gitBriefing');
  const toast = useToast();
  const revealFailure = useRevealFailure();
  const shown = !error && vaultRootPath ? log : null;
  const hasLog = shown !== null && shown.total + shown.newer + shown.damaged > 0;
  return (
    <section aria-labelledby="ai-audit-title" className="min-w-0" data-testid="ai-audit-tail">
      <SettingsGroupHeading id="ai-audit-title" label={t('auditTitle')} />
      <div className="mt-1.5 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {!vaultRootPath ? (
          <p className="text-body text-[color:var(--color-text-tertiary)]" data-testid="ai-audit-no-vault">
            {tBriefing('sourceAudit')}
          </p>
        ) : error ? (
          <div className="flex min-w-0 items-center gap-2" data-testid="ai-audit-error">
            <p className="text-body text-[color:var(--color-text-secondary)]" role="status">
              {t(error === 'changed' ? 'auditChanged' : error === 'expired' ? 'auditReadExpired' : 'auditReadFailed')}
            </p>
            <Chip size="lg" tone="secondary" onClick={retry} data-testid="ai-audit-retry">{t('auditRetry')}</Chip>
          </div>
        ) : log === null ? (
          // Not read yet: hold the line's height and say nothing rather than a false zero.
          <p aria-hidden className="min-h-[var(--leading-body)]" data-testid="ai-audit-reading" />
        ) : !hasLog ? (
          <p className="text-body text-[color:var(--color-text-tertiary)]" data-testid="ai-audit-count" data-count={0}>
            {t('auditEmpty')}
          </p>
        ) : log.total > 0 ? (
          <p className="text-body text-[color:var(--color-text-secondary)]" data-testid="ai-audit-count" data-count={log.total}>
            {t('auditSummary', { count: log.total })}
          </p>
        ) : null}
        {/* It selects the log file itself, and exists only once there is one: a button that
            promised the file and opened a folder without it would mislead. */}
        {hasLog && vaultRootPath ? (
          <Chip
            size="lg"
            tone="secondary"
            hoverInk="strong"
            hoverBorder="strong"
            data-testid="ai-audit-open"
            onClick={() => void revealTauriVaultFile(vaultRootPath, SENT_LOG_RELATIVE_PATH).catch((error: unknown) => toast.show(revealFailure(error), 'error'))}
            className={cn(ROW_CHIP, 'ml-auto')}
          >
            {t('auditOpen')}
          </Chip>
        ) : null}
      </div>
      <div className="mt-2 grid gap-2">
        {shown && shown.newer > 0 ? (
          <p className="max-w-[var(--measure-prose)] text-body leading-body text-[color:var(--color-text-secondary)]" data-testid="ai-audit-newer">
            {t('auditNewer', { count: shown.newer })}
          </p>
        ) : null}
        {shown && shown.damaged > 0 ? (
          <p className="max-w-[var(--measure-prose)] text-body leading-body text-[color:var(--color-text-secondary)]" data-testid="ai-audit-damaged">
            {t('auditDamaged', { count: shown.damaged })}
          </p>
        ) : null}
        {shown && shown.rows.length > 0 ? (
          <ol className="grid gap-1" aria-label={t('auditRecent', { count: shown.rows.length })}>
            {[...shown.rows].reverse().map((row, index) => (
              <li key={`${row.sentAt}-${index}`} className="flex min-w-0 items-center gap-2" data-testid="ai-audit-row">
                <span className="shrink-0 font-mono text-label text-[color:var(--color-text-tertiary)]">
                  {formatAuditTime(row.sentAt)}
                </span>
                <span className="min-w-0 flex-1 truncate text-label text-[color:var(--color-text-tertiary)]">
                  {row.to} · {auditPurposeLabel(row.purpose, t)} ·{' '}
                  {auditScopeLabel(row.what, t)}
                </span>
                <span
                  className={cn(
                    'shrink-0 text-label',
                    row.ended === 'ok'
                      ? 'text-[color:var(--color-text-secondary)]'
                      : row.ended === 'unknown'
                        ? 'text-[color:var(--color-text-tertiary)]'
                        : 'text-[color:var(--color-danger-text)]',
                  )}
                >
                  {row.ended === 'ok'
                    ? t('auditOutcomeOk')
                    : row.ended === 'denied'
                      ? t('auditOutcomeDenied')
                      : row.ended === 'error'
                        ? t('auditOutcomeError')
                        : row.ended === 'open'
                          ? t('auditOutcomeOpen')
                          : t('auditOutcomeUnknown')}
                </span>
              </li>
            ))}
          </ol>
        ) : null}
        {vaultRootPath ? (
          <p className="max-w-[var(--measure-prose)] text-body leading-body text-[color:var(--color-text-tertiary)]">
            <span className="font-mono">{SENT_LOG_RELATIVE_PATH}</span>
            {' · '}
            {t('auditPathNote')}
          </p>
        ) : null}
      </div>
    </section>
  );
}
