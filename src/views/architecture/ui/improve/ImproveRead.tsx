import { useFormatter, useLocale, useTranslations } from 'use-intl';

import type { HarnessImproveKind, HarnessImproveState } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { Button, Disclosure } from '@/shared/ui';

import { partialLines, retentionDays } from '../../lib/improve-format';
import { ImproveMemoryFolders } from './ImproveMemoryFolders';
import { kindTitle, shortDate } from './improve-text';

/**
 * What the last check read, behind one disclosure under the board, then the dismissed kinds with
 * Restore and the memory folder when there are several. Which sessions, subagent runs and notes the last check
 * counted, the subagent runs, files and long commands it left unread or uncompared, what is kept and for how long, and the
 * first-check notice once the first check has ended sit behind the disclosure.
 */
export function ImproveRead({
  state,
  busy,
  onRestore,
  onChooseFolder,
}: {
  state: HarnessImproveState;
  busy: boolean;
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
    <section aria-label={t('info.whatRead.title')} data-testid="harness-improve-read" className="flex flex-col items-start gap-3">
      <Disclosure
        summary={t('board.read', { sessions: read.sessions, subagents: read.subagents, notes: read.notes })}
        summaryTestId="harness-improve-read-toggle"
      >
        <div data-testid="harness-improve-read-panel" className="flex max-w-[var(--measure-prose)] flex-col gap-2 pl-6 pt-2 text-body text-[color:var(--color-text-secondary)]">
          {read.fromAtMs !== null && read.toAtMs !== null && read.sessions + read.subagents > 0 ? (
            <p data-testid="harness-improve-read-sessions">
              {t('read.sessions', {
                sessions: read.sessions,
                subagents: read.subagents,
                from: shortDate(format, read.fromAtMs),
                to: shortDate(format, read.toAtMs),
                folders,
              })}
            </p>
          ) : null}
          {read.waitingSubagents > 0 ? (
            <p data-testid="harness-improve-read-waiting">{t('read.waitingSubagents', { count: read.waitingSubagents })}</p>
          ) : null}
          {read.skippedLongCommands > 0 ? (
            <p data-testid="harness-improve-read-skipped">{t('read.skippedLongCommands', { count: read.skippedLongCommands })}</p>
          ) : null}
          {state.partial.length > 0 ? (
            <ul className="flex flex-col gap-1" data-testid="harness-improve-partial">
              {partialLines(state.partial).map(({ reason, count }) => (
                <li key={reason}>{t(`partial.${reason}`, { count })}</li>
              ))}
            </ul>
          ) : null}
          {read.memoryPath !== null ? (
            <p data-testid="harness-improve-read-memory">{t('read.memory', { notes: read.notes, path: read.memoryPath })}</p>
          ) : null}
          <p>{days === null ? t('read.keptOff') : t('read.kept', { days })}</p>
          <p data-testid="harness-improve-read-notice">{t('notice.firstCheck')}</p>
          <p className="text-label text-[color:var(--color-text-tertiary)]">{t('read.settings')}</p>
        </div>
      </Disclosure>

      {read.dismissed.length > 0 ? (
        <div className="flex w-full flex-col gap-1" data-testid="harness-improve-dismissed">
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
