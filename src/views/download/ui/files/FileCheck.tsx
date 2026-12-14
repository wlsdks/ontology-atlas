import { Fragment, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import {
  buildRecordCommand,
  checksumCommand,
  filesFor,
  type BuildRecord,
  type ChecksumShell,
  type ReleaseFile,
  type ReleaseFiles,
} from '../../lib/release/release-files';
import { formatAssetSize } from '../../lib/release/release-state';
import { CopyAction } from './CopyAction';

/** A 64-character hash reads as eight groups of eight, four to a line below `sm`. */
const HASH_GROUP_LENGTH = 8;
/** A program's name, the same in every language. */
const WINDOWS_SHELL = 'PowerShell';
const RECORD_LABEL = { recorded: 'recordYes', none: 'recordNone', unknown: 'recordUnknown' } as const satisfies Record<
  BuildRecord,
  string
>;

function hashGroups(hash: string): string[] {
  const groups: string[] = [];
  for (let start = 0; start < hash.length; start += HASH_GROUP_LENGTH) groups.push(hash.slice(start, start + HASH_GROUP_LENGTH));
  return groups;
}

/**
 * One system's files, each with the command that prints its SHA-256 and the hash to compare. A
 * build-record command is shown only for a file GitHub recorded, since it fails for any other. When
 * GitHub answered "none" for every file of the release, one sentence says why instead.
 */
export function FileChecks({ release, shell }: { release: ReleaseFiles; shell: ChecksumShell }) {
  const t = useTranslations('download.files.check');
  const noneRecorded = release.files.every((file) => file.record === 'none');
  return (
    <div data-testid={`download-check-${shell}`} className="flex min-w-0 flex-col gap-4">
      <div className="max-w-[var(--measure-prose)]">
        <h4 className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t('title')}</h4>
        <p className="mt-1.5 break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]">{t('lead')}</p>
      </div>
      {filesFor(release, shell).map((file) => (
        <FileCheck key={file.fileName} file={file} shell={shell} showRecord={!noneRecorded} />
      ))}
      {noneRecorded ? (
        <p data-testid="download-record-missing" className="max-w-[var(--measure-prose)] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]">
          {t('recordMissing', { tag: release.tag })}
        </p>
      ) : null}
    </div>
  );
}

function FileCheck({ file, shell, showRecord }: { file: ReleaseFile; shell: ChecksumShell; showRecord: boolean }) {
  const t = useTranslations('download.files.check');
  return (
    <div data-testid={`download-check-file-${file.format}`} className="min-w-0 rounded-card border border-[color:var(--color-divider)] bg-[color:var(--color-panel)]">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-[color:var(--color-divider)] px-4 py-4 sm:px-5">
        <span className="min-w-0 font-mono text-body-lg leading-body-lg text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{file.fileName}</span>
        <span className="font-mono text-body leading-body text-[color:var(--color-text-tertiary)]">{formatAssetSize(file.sizeBytes)}</span>
        {showRecord ? (
          <span data-testid="download-check-record" className="text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] sm:ml-auto">
            {t('recordLabel')}: {t(RECORD_LABEL[file.record])}
          </span>
        ) : null}
      </div>
      <ol>
        <CheckStep number={1} instruction={t('checksumStep', { shell: shell === 'windows' ? WINDOWS_SHELL : t(`shell.${shell}`) })}>
          <Command text={checksumCommand(shell, file.fileName)} subject={file.fileName} />
        </CheckStep>
        <CheckStep
          number={2}
          instruction={t.rich('hashStep', { nowrap: (chunks) => <span className="whitespace-nowrap">{chunks}</span> })}
        >
          <span
            role="group"
            aria-label={`SHA-256 ${file.sha256}`}
            data-testid="download-check-hash"
            className="inline-grid min-w-0 grid-cols-4 gap-x-2 font-mono text-body leading-body text-[color:var(--color-text-primary)] sm:inline-flex sm:flex-wrap sm:text-body-lg sm:leading-body-lg"
          >
            {hashGroups(file.sha256).map((group, index) => (
              <span key={index} aria-hidden>
                {group}
              </span>
            ))}
          </span>
          <CopyAction text={file.sha256} subject={`SHA-256 ${file.fileName}`} />
        </CheckStep>
        {file.record === 'recorded' ? (
          <CheckStep number={3} instruction={t('recordStep')}>
            <Command text={buildRecordCommand(shell, file.fileName)} subject={file.fileName} />
          </CheckStep>
        ) : null}
      </ol>
    </div>
  );
}

/** Below `sm` the value stacks above its copy button, so a long command or hash keeps the full width. */
function CheckStep({ number, instruction, children }: { number: number; instruction: ReactNode; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 border-t border-[color:var(--color-border-soft)] px-4 py-4 first:border-t-0 sm:px-5">
      <span aria-hidden className="tabular-nums text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]">
        {number}
      </span>
      <div className="min-w-0">
        <p className="text-body-lg leading-body-lg text-[color:var(--color-text-primary)] [text-wrap:pretty]">{instruction}</p>
        <div className="mt-2 flex min-w-0 flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">{children}</div>
      </div>
    </li>
  );
}

/**
 * A command wraps instead of scrolling: a scrolled line hides its end, where the repository is named.
 * A flag stays whole, since a line may otherwise break after its hyphen.
 */
function Command({ text, subject }: { text: string; subject: string }) {
  return (
    <>
      <code className="min-w-0 whitespace-pre-wrap font-mono text-body leading-body text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
        {text.split(' ').map((word, index) => (
          <Fragment key={index}>
            {index > 0 ? ' ' : null}
            {word.startsWith('-') ? <span className="whitespace-nowrap">{word}</span> : word}
          </Fragment>
        ))}
      </code>
      <CopyAction text={text} subject={subject} />
    </>
  );
}
