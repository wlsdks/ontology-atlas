import { useState } from 'react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import {
  buildRecordCommand,
  checksumCommand,
  filesFor,
  PLATFORM_NAME,
  type BuildRecord,
  type ChecksumShell,
  type ReleaseFile,
  type ReleaseFiles,
} from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import { CopyAction } from './CopyAction';
import { NotInRelease } from './NotInRelease';

const CHECK_TITLE_ID = 'download-check-title';
const SHELLS: readonly ChecksumShell[] = ['mac', 'windows', 'linux'];
const HASH_HALF = 32;
/** An algorithm's and a program's names, the same in every language. */
const SHA256_LABEL = 'SHA-256';
const WINDOWS_SHELL = 'PowerShell';
const RECORD_LABEL = { recorded: 'recordYes', none: 'recordNone', unknown: 'recordUnknown' } as const satisfies Record<
  BuildRecord,
  string
>;

/**
 * "Check your download": every file's full SHA-256 from the release facts, then the commands for the
 * chosen system. A build-record command is shown only for a file GitHub recorded, since it fails for
 * any other; the release is said to predate build records only when GitHub answered "none" for every file.
 */
export function FileCheckSection({ release, visitorShell }: { release: ReleaseFiles; visitorShell: ChecksumShell }) {
  const t = useTranslations('download.files.check');
  const [chosenShell, setChosenShell] = useState<ChecksumShell | null>(null);
  const shell = chosenShell ?? visitorShell;
  if (!release.published) return null;

  return (
    <section aria-labelledby={CHECK_TITLE_ID} data-testid="download-check" className="mt-16 min-w-0 sm:mt-20">
      <h2
        id={CHECK_TITLE_ID}
        className="text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)] [text-wrap:balance]"
      >
        {t('title')}
      </h2>
      <p className="mt-3 max-w-prose text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]">{t('lead')}</p>

      <FileTable files={release.files} />

      <SegmentedControl
        labelledBy={CHECK_TITLE_ID}
        className="mt-8"
        value={shell}
        onChange={setChosenShell}
        options={SHELLS.map((value) => ({ value, label: PLATFORM_NAME[value], testId: `download-shell-${value}` }))}
        testId="download-shell"
      />
      <ShellCommands release={release} shell={shell} />
    </section>
  );
}

function FileTable({ files }: { files: readonly ReleaseFile[] }) {
  const t = useTranslations('download.files.check');
  const record = (file: ReleaseFile) => t(RECORD_LABEL[file.record]);
  const cell = 'border-b border-[color:var(--color-divider)] py-3 pr-4 align-middle';
  return (
    <>
      <table data-testid="download-file-table" className="mt-8 hidden w-full border-collapse text-left md:table">
        <thead>
          <tr className="text-label leading-label text-[color:var(--color-text-secondary)]">
            <th scope="col" className={cn(cell, 'font-normal')}>{t('columns.file')}</th>
            <th scope="col" className={cn(cell, 'font-normal')}>{t('columns.size')}</th>
            <th scope="col" className={cn(cell, 'font-normal')}>{SHA256_LABEL}</th>
            <th scope="col" className={cn(cell, 'font-normal')}>{t('columns.record')}</th>
            <td className={cell} />
          </tr>
        </thead>
        <tbody>
          {files.map((file) => (
            <tr key={file.fileName} data-testid={`download-file-row-${file.format}`}>
              <th scope="row" className={cn(cell, 'font-mono text-label leading-label font-normal text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]')}>
                {file.fileName}
              </th>
              <td className={cn(cell, 'whitespace-nowrap font-mono text-label leading-label text-[color:var(--color-text-secondary)]')}>
                {formatAssetSize(file.sizeBytes)}
              </td>
              <td data-testid="download-file-sha256" className={cn(cell, 'font-mono text-label leading-label text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]')}>
                {file.sha256}
              </td>
              <td className={cn(cell, 'whitespace-nowrap text-body leading-body text-[color:var(--color-text-secondary)]')}>{record(file)}</td>
              <td className={cn(cell, 'pr-0 text-right')}>
                <CopyAction text={file.sha256} subject={`SHA-256 ${file.fileName}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Below `md` the table cannot hold a 64-character hash, so each file stacks its facts. */}
      <ul className="mt-8 flex flex-col gap-3 md:hidden">
        {files.map((file) => (
          <li key={file.fileName} className="min-w-0 rounded-card border border-[color:var(--color-divider)] p-4">
            <p className="font-mono text-label leading-label text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{file.fileName}</p>
            <p className="mt-1 text-label leading-label text-[color:var(--color-text-secondary)]">
              <span className="font-mono">{formatAssetSize(file.sizeBytes)}</span> · {t('columns.record')}: {record(file)}
            </p>
            <div className="mt-2 flex items-end justify-between gap-3">
              <p className="min-w-0 font-mono text-label leading-label text-[color:var(--color-text-primary)]" aria-label={`SHA-256 ${file.sha256}`}>
                <span className="block">{file.sha256.slice(0, HASH_HALF)}</span>
                <span className="block">{file.sha256.slice(HASH_HALF)}</span>
              </p>
              <CopyAction text={file.sha256} subject={`SHA-256 ${file.fileName}`} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

function ShellCommands({ release, shell }: { release: ReleaseFiles; shell: ChecksumShell }) {
  const t = useTranslations('download.files.check');
  const files = filesFor(release, shell);
  const recorded = files.filter((file) => file.record === 'recorded');
  const noneRecorded = files.every((file) => file.record === 'none');
  const step = 'mt-6 text-body leading-body text-[color:var(--color-text-primary)] [text-wrap:pretty]';

  if (files.length === 0) {
    return (
      <NotInRelease tag={release.tag} platform={PLATFORM_NAME[shell]} testId="download-shell-missing" className={step} />
    );
  }

  return (
    <div data-testid="download-shell-commands">
      <p className={step}>{t('checksumStep', { shell: shell === 'windows' ? WINDOWS_SHELL : t(`shell.${shell}`) })}</p>
      <CommandBlock lines={files.map((file) => ({ command: checksumCommand(shell, file.fileName), subject: file.fileName }))} />
      {recorded.length > 0 ? (
        <>
          <p className={step}>{t('recordStep')}</p>
          <CommandBlock lines={recorded.map((file) => ({ command: buildRecordCommand(shell, file.fileName), subject: file.fileName }))} />
        </>
      ) : noneRecorded ? (
        <p data-testid="download-record-missing" className={cn(step, 'text-[color:var(--color-text-secondary)]')}>
          {t('recordMissing', { tag: release.tag })}
        </p>
      ) : null}
    </div>
  );
}

/** Below `sm` a command wraps instead of scrolling: the part that varies is the file name at its end. */
function CommandBlock({ lines }: { lines: readonly { command: string; subject: string }[] }) {
  return (
    <ul className="mt-3 flex flex-col gap-1 rounded-card border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] px-4 py-3">
      {lines.map((line) => (
        <li key={line.command} className="flex min-w-0 items-center justify-between gap-3">
          <code className="min-w-0 whitespace-pre-wrap font-mono text-label leading-label text-[color:var(--color-text-primary)] [overflow-wrap:anywhere] sm:overflow-x-auto sm:whitespace-pre">
            {line.command}
          </code>
          <CopyAction text={line.command} subject={line.subject} />
        </li>
      ))}
    </ul>
  );
}
