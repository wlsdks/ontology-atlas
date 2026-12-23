import type { RefObject } from 'react';
import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Button, Checkbox } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import {
  allNoteVaultRowsTicked,
  areAllNotes,
  isBringAgain,
  isNewNoteVaultRow,
  namesShown,
  noteVaultChangeCounts,
  noteVaultCopiesThat,
  noteVaultFilesToCopy,
  noteVaultRowKey,
  noteVaultWaiting,
} from '../model/note-vault-flow';
import type { NoteVaultState } from '../model/use-note-vault';
import { NoteVaultLeftOut } from './NoteVaultLeftOut';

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
  onReplaceUnrecorded,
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
  /** The person chose the vault's version of the copies nothing is recorded of, or took it back. */
  onReplaceUnrecorded: (replace: boolean) => void;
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

  const { scan, ticked, replaceUnrecorded } = state;
  if (scan.state !== 'ready') {
    return (
      <div data-testid={id} data-state={scan.state} className="mt-2 flex flex-col gap-4">
        <p role="status" data-testid={`${id}-${scan.state}`} className="max-w-prose break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
          {t(scan.state, { name: scan.vault })}
        </p>
        <NoteVaultLeftOut id={id} scan={scan} edited={[]} />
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
  const files = noteVaultFilesToCopy(scan, state);
  const counts = again ? noteVaultChangeCounts(scan, state) : null;
  const waiting = noteVaultWaiting(scan, ticked);
  const unrecorded = noteVaultCopiesThat(scan, ticked, 'unrecorded');
  const selectAllId = `${id}-select-all`;
  return (
    <div data-testid={id} data-state="ready" data-again={again} className="mt-1 flex flex-col">
      <p data-testid={`${id}-landing`} className="max-w-prose break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
        {t('landing', { landing: scan.landing })}
        {scan.nameTaken ? ` ${t('nameTaken')}` : null}
      </p>
      {counts ? (
        <div className="mt-3 flex flex-col gap-1">
          <p data-testid={`${id}-again`} className="break-keep text-body leading-prose text-[color:var(--color-text-primary)] tabular-nums">
            {ticked.size > 0 ? t('againSummary', counts) : t('againChoose')}
          </p>
          {waiting.new > 0 ? <p data-testid={`${id}-news-unticked`} className="break-keep text-label leading-prose text-[color:var(--color-text-secondary)] tabular-nums">{t('newsUnticked', { count: waiting.new })}</p> : null}
          {counts.changed > 0 ? <p className={NOTE}>{t('againReplace')}</p> : null}
        </div>
      ) : null}
      {/* Before the list, not under it: it changes what the press does to the repository. */}
      {scan.inGitWorkTree ? (
        <div data-testid={`${id}-git`} className="mt-3 flex items-start gap-2 rounded-card bg-[color:var(--color-overlay-2)] px-2.5 py-2">
          <GitBranch size={ICON_SIZE.md} aria-hidden className="mt-0.5 shrink-0 text-[color:var(--color-text-tertiary)]" />
          <p className="break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">{t('git', { landing: scan.landing })}</p>
        </div>
      ) : null}

      {/*
        One table: the header row holds Select all in the rows' checkbox column and names the count
        column, so each number sits under its heading instead of a line's width from its folder.
      */}
      <ul
        data-testid={`${id}-rows`}
        aria-labelledby={`${id}-heading`}
        className="mt-4 flex flex-col divide-y divide-[color:var(--color-divider)] overflow-hidden rounded-card border border-[color:var(--color-divider)]"
      >
        <li data-testid={`${id}-head`} className="flex min-h-[var(--control-h-lg)] items-center gap-3 bg-[color:var(--color-overlay-1)] px-3.5 py-1.5">
          {/*
            Focus lands here, not on Select all, so no box wears a ring at rest; the heading comes first in
            the DOM so the first Tab reaches Select all, which `order-first` still draws in the box column.
          */}
          <h3
            id={`${id}-heading`}
            ref={focusTarget as RefObject<HTMLHeadingElement | null>}
            tabIndex={-1}
            className="min-w-0 flex-1 text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] focus:outline-hidden"
          >
            {t('chooseFolders')}
            <span aria-hidden className="text-[color:var(--color-text-quaternary)]"> · </span>
            <label htmlFor={selectAllId} className="cursor-pointer font-normal text-[color:var(--color-text-secondary)]">
              {t('selectAll')}
            </label>
          </h3>
          <Checkbox
            id={selectAllId}
            data-testid={`${id}-select-all`}
            aria-label={t('selectAll')}
            checked={allNoteVaultRowsTicked(scan, ticked)}
            onChange={onToggleAll}
            label={null}
            className="order-first shrink-0 gap-0"
          />
          <span className="shrink-0 text-label text-[color:var(--color-text-tertiary)]">{t('countColumn', { only: areAllNotes(scan.rows.flatMap((row) => row.files)) ? 'notes' : 'mixed' })}</span>
        </li>
        {scan.rows.map((row) => {
          const key = noteVaultRowKey(row);
          return (
            <li key={key || '\u0000top'}>
              <Checkbox
                data-testid={`${id}-row`}
                data-folder={key}
                checked={ticked.has(key)}
                onChange={(event) => onToggleRow(key, event.target.checked)}
                className="min-h-[var(--control-h-lg)] w-full gap-3 px-3.5 py-1.5 hover:bg-[color:var(--color-overlay-1)]"
                label={
                  <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
                    <span className={row.folder === null ? 'min-w-0 text-[color:var(--color-text-secondary)]' : 'min-w-0 [overflow-wrap:anywhere]'}>
                      {row.folder === null ? t('topLevel') : row.folder.normalize('NFC')}
                      {again && isNewNoteVaultRow(row) ? <span data-testid={`${id}-new-row`} className="ml-2 text-label text-[color:var(--color-text-tertiary)]">{t('newRow')}</span> : null}
                    </span>
                    <span data-testid={`${id}-count`} className="shrink-0 text-label tabular-nums text-[color:var(--color-text-tertiary)]">
                      {t('folderCount', { count: row.files.length })}
                    </span>
                  </span>
                }
              />
            </li>
          );
        })}
      </ul>

      {unrecorded.length > 0 ? (
        <div data-testid={`${id}-unrecorded`} className="mt-3 flex flex-col gap-1 rounded-card bg-[color:var(--color-overlay-2)] px-3.5 py-2.5 text-label leading-prose">
          <p id={`${id}-unrecorded-why`} className="break-keep text-[color:var(--color-text-secondary)]">{t('unrecorded', { count: unrecorded.length })}</p>
          <p className="text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{namesShown(unrecorded)}</p>
          <Checkbox
            data-testid={`${id}-replace-unrecorded`}
            aria-describedby={`${id}-unrecorded-why`}
            checked={replaceUnrecorded}
            onChange={(event) => onReplaceUnrecorded(event.target.checked)}
            className="mt-1"
            label={t('replaceUnrecorded')}
          />
        </div>
      ) : null}

      <NoteVaultLeftOut id={id} scan={scan} edited={noteVaultCopiesThat(scan, ticked, 'edited')} className="mt-3" />

      <div className="mt-3 flex flex-col gap-2">
        {scan.instructionCopies.length > 0 ? (
          <p data-testid={`${id}-instruction-copies`} className="break-keep text-label leading-prose text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
            {t('instructionCopies', { names: namesShown(scan.instructionCopies), landing: scan.landing })}
          </p>
        ) : null}
        <p data-testid={`${id}-not-taken`} className={NOTE}>{t('notTaken')}</p>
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

      {/* Over the dialog's own padding and always in view: a vault of many folders is longer than the dialog. */}
      <div className="sticky -bottom-4 -mx-4 -mb-4 mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--color-divider)] bg-[color:var(--color-panel)] px-4 py-3">
        <Button variant="ghost" onClick={onBack}>
          {tImport('back')}
        </Button>
        <Button
          variant="primary"
          data-testid={`${id}-copy`}
          data-count={files.length}
          busy={busyLine !== null}
          disabled={files.length === 0}
          onClick={onCopy}
        >
          {again && (files.length > 0 || waiting.new + waiting.changed === 0) ? t('bringChanges', { count: files.length }) : t('copy', { count: files.length, only: areAllNotes(files) ? 'notes' : 'mixed' })}
        </Button>
      </div>
    </div>
  );
}
