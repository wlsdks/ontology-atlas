import type { RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { Button, Checkbox } from '@/shared/ui';

import {
  allNoteVaultRowsTicked,
  isBringAgain,
  noteVaultChangeCounts,
  noteVaultFilesToCopy,
  noteVaultRowKey,
} from '../model/note-vault-flow';
import type { NoteVaultState } from '../model/use-note-vault';

const NOTE = 'break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]';

/**
 * The note vault between its folder panel and the copy: reading it, then the folders to tick, or
 * why nothing can be copied. A press copies only what the ticked rows hold.
 */
export function ImportNoteVaultStep({
  testIdPrefix,
  state,
  busyLine,
  privacyLine,
  focusTarget,
  onBack,
  onChooseAnother,
  onToggleRow,
  onToggleAll,
  onCopy,
}: {
  testIdPrefix: string;
  state: Exclude<NoteVaultState, { phase: 'idle' }>;
  /** Said while another copy of this folder runs: the press waits for it. */
  busyLine: string | null;
  privacyLine: string;
  focusTarget: RefObject<HTMLElement | null>;
  onBack: () => void;
  onChooseAnother: () => void;
  onToggleRow: (key: string, ticked: boolean) => void;
  onToggleAll: () => void;
  onCopy: () => void;
}) {
  const t = useTranslations('libraryImport.noteVault');
  const tImport = useTranslations('libraryImport');
  const id = `${testIdPrefix}-note-vault`;

  if (state.phase === 'reading') {
    return (
      <div data-testid={id} data-state="reading" className="mt-2 flex flex-col gap-4">
        <p role="status" aria-live="polite" data-testid={`${id}-reading`} className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
          {t('reading', { name: state.vault.name, count: state.files })}
        </p>
        <div className="flex justify-start">
          <Button ref={focusTarget as RefObject<HTMLButtonElement | null>} variant="ghost" onClick={onBack} data-testid={`${id}-back`}>
            {tImport('back')}
          </Button>
        </div>
      </div>
    );
  }

  const { scan, ticked } = state;
  if (scan.state !== 'ready') {
    return (
      <div data-testid={id} data-state={scan.state} className="mt-2 flex flex-col gap-4">
        <p role="status" data-testid={`${id}-${scan.state}`} className="max-w-prose break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
          {t(scan.state, { name: scan.vault })}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" onClick={onBack}>
            {tImport('back')}
          </Button>
          <Button ref={focusTarget as RefObject<HTMLButtonElement | null>} variant="primary" onClick={onChooseAnother} data-testid={`${id}-choose-another`}>
            {t('chooseAnother')}
          </Button>
        </div>
      </div>
    );
  }

  const again = isBringAgain(scan);
  const files = noteVaultFilesToCopy(scan, ticked);
  const counts = again ? noteVaultChangeCounts(scan, ticked) : null;
  return (
    <div data-testid={id} data-state="ready" data-again={again} className="mt-1 flex flex-col">
      <p data-testid={`${id}-landing`} className="max-w-prose break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
        {t('landing', { landing: scan.landing })}
      </p>
      {counts ? (
        <div className="mt-3 flex flex-col gap-1">
          <p data-testid={`${id}-again`} className="break-keep text-body leading-prose text-[color:var(--color-text-primary)] tabular-nums">
            {t('againSummary', counts)}
          </p>
          <p className={NOTE}>{t('againReplace')}</p>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('chooseFolders')}</h3>
        <Checkbox
          ref={focusTarget as RefObject<HTMLInputElement | null>}
          data-testid={`${id}-select-all`}
          checked={allNoteVaultRowsTicked(scan, ticked)}
          onChange={onToggleAll}
          label={t('selectAll')}
          className="mr-2 gap-2 text-label text-[color:var(--color-text-secondary)]"
        />
      </div>
      <ul data-testid={`${id}-rows`} className="mt-1 flex flex-col">
        {scan.rows.map((row) => {
          const key = noteVaultRowKey(row);
          return (
            <li key={key || '\u0000top'}>
              <Checkbox
                data-testid={`${id}-row`}
                data-folder={key}
                checked={ticked.has(key)}
                onChange={(event) => onToggleRow(key, event.target.checked)}
                className="min-h-[var(--control-h-lg)] w-full gap-3 rounded-chip px-2 py-1.5 hover:bg-[color:var(--color-overlay-1)]"
                label={
                  <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                    <span className={row.folder === null ? 'min-w-0 text-[color:var(--color-text-secondary)]' : 'min-w-0 [overflow-wrap:anywhere]'}>
                      {row.folder === null ? t('topLevel') : row.folder.normalize('NFC')}
                    </span>
                    <span className="shrink-0 text-label tabular-nums text-[color:var(--color-text-tertiary)]">
                      {t('folderCount', { count: row.files.length })}
                    </span>
                  </span>
                }
              />
            </li>
          );
        })}
      </ul>

      <div className="mt-3 flex flex-col gap-2">
        <p data-testid={`${id}-not-taken`} className={NOTE}>{t('notTaken')}</p>
        {scan.inGitWorkTree ? (
          <p
            data-testid={`${id}-git`}
            className="break-keep border-l border-[color:var(--color-border-strong)] pl-2.5 text-label leading-prose text-[color:var(--color-text-secondary)]"
          >
            {t('git', { landing: scan.landing })}
          </p>
        ) : null}
        {again && scan.gone > 0 ? (
          <p data-testid={`${id}-gone`} className={NOTE}>{t('gone', { count: scan.gone })}</p>
        ) : null}
        <p data-testid={`${id}-privacy`} className={NOTE}>{privacyLine}</p>
        {scan.icloudOnly > 0 ? (
          <p data-testid={`${id}-icloud`} className="break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">
            {t('icloud', { count: scan.icloudOnly })}
          </p>
        ) : null}
        {busyLine ? (
          <p role="status" data-testid={`${id}-busy`} className="text-label leading-prose text-[color:var(--color-text-secondary)]">{busyLine}</p>
        ) : null}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack}>
          {tImport('back')}
        </Button>
        <Button
          variant="primary"
          data-testid={`${id}-copy`}
          data-count={files.length}
          disabled={files.length === 0 || busyLine !== null}
          onClick={onCopy}
        >
          {again ? t('bringChanges', { count: files.length }) : t('copy', { count: files.length })}
        </Button>
      </div>
    </div>
  );
}
