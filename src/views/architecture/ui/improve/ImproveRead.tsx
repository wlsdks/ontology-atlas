import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type { HarnessImproveKind, HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { Button, Checkbox } from '@/shared/ui';

import { retentionDays } from '../../lib/improve-format';
import { ImproveMemoryFolders } from './ImproveMemoryFolders';
import { kindTitle, shortDate } from './improve-text';

const LINE = 'max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)]';

/**
 * What this read: which sessions and notes the last check counted, what is kept and for how long,
 * the background switch, the dismissed kinds with Restore, and the memory folder when there are
 * several. The first-check notice stays here once the header no longer shows it.
 */
export function ImproveRead({
  state,
  busy,
  showNotice,
  onSwitch,
  onRestore,
  onChooseFolder,
}: {
  state: HarnessImproveState;
  busy: boolean;
  showNotice: boolean;
  onSwitch: (enabled: boolean) => void;
  onRestore: (kind: HarnessImproveKind) => void;
  onChooseFolder: (folderId: string) => void;
}) {
  const t = useTranslations('harnessImprove');
  const locale = useLocale();
  const format = useFormatter();
  const read = state.read;
  const days = retentionDays(read.retention);
  const folders = new Intl.ListFormat(locale, { type: 'conjunction' }).format(read.folders);
  return (
    <section aria-labelledby="harness-improve-read-title" data-testid="harness-improve-read" className="flex flex-col gap-3">
      <h2 id="harness-improve-read-title" className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        {t('read.title')}
      </h2>
      <div className="flex flex-col gap-1.5">
        {read.fromAtMs !== null && read.toAtMs !== null && read.sessions + read.subagents > 0 ? (
          <p className={LINE} data-testid="harness-improve-read-sessions">
            {t('read.sessions', {
              sessions: read.sessions,
              subagents: read.subagents,
              from: shortDate(format, read.fromAtMs),
              to: shortDate(format, read.toAtMs),
              folders,
            })}
          </p>
        ) : null}
        {read.memoryPath !== null ? (
          <p className={LINE} data-testid="harness-improve-read-memory">
            {t('read.memory', { notes: read.notes, path: read.memoryPath })}
          </p>
        ) : null}
        <p className={LINE}>{days === null ? t('read.keptOff') : t('read.kept', { days })}</p>
        {showNotice ? <p className={LINE} data-testid="harness-improve-read-notice">{t('notice.firstCheck')}</p> : null}
        <p className="text-label text-[color:var(--color-text-tertiary)]">{t('read.settings')}</p>
      </div>

      <div className="flex flex-col gap-1">
        <Checkbox
          label={t('read.switch')}
          checked={read.enabled}
          disabled={busy}
          data-testid="harness-improve-switch"
          aria-describedby="harness-improve-switch-hint"
          onChange={(event) => onSwitch(event.target.checked)}
        />
        <p id="harness-improve-switch-hint" className="pl-6 text-label text-[color:var(--color-text-tertiary)]">{t('read.switchHint')}</p>
      </div>

      {read.dismissed.length > 0 ? (
        <div className="flex flex-col gap-1" data-testid="harness-improve-dismissed">
          <p className="text-body text-[color:var(--color-text-secondary)]">{t('read.dismissed', { count: read.dismissed.length })}</p>
          <ul className="flex flex-col">
            {read.dismissed.map((entry) => (
              <li key={entry.kind} data-kind={entry.kind} className="flex items-center justify-between gap-3 border-b border-[color:var(--color-divider)] py-1.5">
                <span className="text-body text-[color:var(--color-text-primary)]">
                  {kindTitle(t, entry.kind)}
                  <span className="ml-2 text-label text-[color:var(--color-text-tertiary)]">
                    {entry.mode === 'never' ? t('action.never') : t('action.notNow')} · {shortDate(format, entry.atMs)}
                  </span>
                </span>
                <Button variant="ghost" size="sm" disabled={busy} data-testid="harness-improve-restore" onClick={() => onRestore(entry.kind)}>
                  {t('read.restore')}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Before a choice the chooser stands in place of the proposals instead. */}
      {state.memoryFolders.length > 1 && state.memoryFolders.some((folder) => folder.chosen) ? (
        <ImproveMemoryFolders folders={state.memoryFolders} busy={busy} onChoose={onChooseFolder} />
      ) : null}
    </section>
  );
}
