import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';
import { cn } from '@/shared/lib/cn';
import { useHydrated } from '@/shared/lib/render-timing/use-hydrated';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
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
import phone from '../phone/phone-page.module.css';
import { CopyAction } from './CopyAction';
import { NOTE_CLASS } from './text-class';

const CHECK_TITLE_ID = 'download-check-title';
const SHELLS: readonly ChecksumShell[] = ['mac', 'windows', 'linux'];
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
 * "Check your download", folded because no install needs it: one panel per system, each file with the command that prints its SHA-256 and
 * the hash to compare. A build-record command is shown only for a file GitHub recorded, since it fails
 * for any other. When GitHub answered "none" for every file, the build-record fact is left out and one
 * sentence says why. With scripts off every panel stands stacked; with them, the control shows one.
 */
export function FileCheckSection({ release, visitorShell }: { release: ReleaseFiles; visitorShell: ChecksumShell }) {
  const t = useTranslations('download.files.check');
  const hydrated = useHydrated();
  const [chosenShell, setChosenShell] = useState<ChecksumShell | null>(null);
  const shell = chosenShell ?? visitorShell;
  if (!release.published) return null;
  const noneRecorded = release.files.every((file) => file.record === 'none');

  return (
    <details data-testid="download-check" className={cn(phone.check, 'group mt-12 min-w-0 rounded-card bg-[color:var(--color-elevated)]')}>
      <summary className="flex min-h-11 list-none flex-wrap items-center gap-x-2 gap-y-1 rounded-card px-4 py-3 hover:bg-[color:var(--color-overlay-2)] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)] [&::-webkit-details-marker]:hidden">
        <ChevronRight size={ICON_SIZE.lg} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)] group-open:rotate-90" />
        <h2 id={CHECK_TITLE_ID} className="text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          {t('title')}
        </h2>
        <span className={cn(NOTE_CLASS, 'ml-2')}>{t('summary')}</span>
      </summary>
      <div className="px-4 pb-5">
      {hydrated ? (
        <SegmentedControl
          labelledBy={CHECK_TITLE_ID}
          className="mt-2"
          value={shell}
          onChange={setChosenShell}
          options={SHELLS.map((value) => ({ value, label: PLATFORM_NAME[value], testId: `download-shell-${value}` }))}
          testId="download-shell"
        />
      ) : null}
      {SHELLS.map((panelShell) => (
        <ShellPanel
          key={panelShell}
          release={release}
          shell={panelShell}
          hidden={hydrated && panelShell !== shell}
          titled={!hydrated}
          showRecord={!noneRecorded}
        />
      ))}
      {noneRecorded ? (
        <p data-testid="download-record-missing" className="mt-4 max-w-[var(--measure-prose)] text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] [text-wrap:pretty]">
          {t('recordMissing', { tag: release.tag })}
        </p>
      ) : null}
      </div>
    </details>
  );
}

function ShellPanel({
  release,
  shell,
  hidden,
  titled,
  showRecord,
}: {
  release: ReleaseFiles;
  shell: ChecksumShell;
  hidden: boolean;
  /** Without the control, each stacked panel names its system. */
  titled: boolean;
  showRecord: boolean;
}) {
  const t = useTranslations('download.files');
  const files = filesFor(release, shell);
  const titleId = `download-check-panel-${shell}-name`;
  return (
    <section aria-labelledby={titleId} data-testid={`download-check-panel-${shell}`} hidden={hidden} className="mt-5">
      <h3
        id={titleId}
        className={cn('mb-3 text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]', !titled && 'sr-only')}
      >
        {PLATFORM_NAME[shell]}
      </h3>
      {files.length === 0 ? (
        <p data-testid={`download-check-panel-${shell}-missing`} className={NOTE_CLASS}>
          {t('missing', { platform: PLATFORM_NAME[shell] })}
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {files.map((file) => (
            <FileCheck key={file.fileName} file={file} shell={shell} showRecord={showRecord} />
          ))}
        </div>
      )}
    </section>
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

/** A command wraps instead of scrolling: a scrolled line hides its end, where the repository is named. */
function Command({ text, subject }: { text: string; subject: string }) {
  return (
    <>
      <code className="min-w-0 whitespace-pre-wrap font-mono text-body leading-body text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
        {text}
      </code>
      <CopyAction text={text} subject={subject} />
    </>
  );
}
