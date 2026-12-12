import { useState } from 'react';
import { useTranslations } from 'use-intl';

import type { ConflictCommit, ConflictFile, ConflictPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { cn } from '@/shared/lib/cn';
import { Button, Disclosure } from '@/shared/ui';
import { StateDot } from '@/shared/ui/measure';

import { ConflictExcerpt } from './ConflictExcerpt';
import { conflictNote } from './conflict-note';
import { fileSentence, SIDES, toolLabel, type ConflictsT, type SideKey } from './conflict-text';

/** Two columns only where each still holds a line of code. */
const TWO_SIDES = 'grid grid-cols-[minmax(0,1fr)] gap-x-4 @min-[40rem]/conflict:grid-cols-2';
const TERTIARY = 'text-label text-[color:var(--color-text-tertiary)]';
const SECONDARY = 'text-pretty text-body text-[color:var(--color-text-secondary)]';

type Copied = { side: SideKey; ok: boolean } | null;

/** One side: its branch, its folder, who works there, what was left out, and the note for its session. */
function Side({ pair, side, copied, onCopy, t }: { pair: ConflictPair; side: SideKey; copied: Copied; onCopy: (side: SideKey) => void; t: ConflictsT }) {
  const { branch, path, agent, inProgress, uncommittedFiles } = pair[side];
  const isBase = pair.bIsBase && side === 'b';
  const mine = copied?.side === side ? copied : null;
  return (
    <div data-testid="harness-conflicts-side" data-side={side} className="flex min-w-0 flex-col items-start gap-1.5">
      <h3 className="max-w-full break-words font-mono text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{branch}</h3>
      {path ? <p className={cn(TERTIARY, 'max-w-full font-mono [overflow-wrap:anywhere]')}>{path}</p> : null}
      {isBase ? (
        <p className={SECONDARY}>{t('side.base', { base: branch })}</p>
      ) : (
        <p className="text-body text-[color:var(--color-text-secondary)]">
          <StateDot tone={agent ? 'live' : 'fine'}>{agent ? t('holder.live', { tool: toolLabel(agent) }) : t('holder.none')}</StateDot>
        </p>
      )}
      {inProgress ? <p className={SECONDARY}>{t('side.inProgress')}</p> : null}
      {uncommittedFiles > 0 ? <p className={SECONDARY}>{t('side.uncommitted', { count: uncommittedFiles })}</p> : null}
      {isBase ? null : (
        <>
          <Button
            variant="outline"
            size="sm"
            data-testid={`harness-conflicts-copy-${side}`}
            className="mt-1 h-auto min-h-[var(--control-h-sm)] max-w-full whitespace-normal py-1 text-left [overflow-wrap:anywhere]"
            onClick={() => onCopy(side)}
          >
            {t('copy.action', { branch })}
          </Button>
          {/* Always mounted, so the answer to a press is announced where the press was. */}
          <p role="status" data-testid={`harness-conflicts-copied-${side}`} className={cn(SECONDARY, 'max-w-full [overflow-wrap:anywhere] empty:hidden', mine?.ok === false && 'text-[color:var(--color-status-warning)]')}>
            {mine === null
              ? null
              : !mine.ok
                ? t('copy.failed')
                : agent
                  ? t('copy.done', { tool: toolLabel(agent), branch })
                  : t('copy.doneNoSession', { path: path ?? '' })}
          </p>
        </>
      )}
    </div>
  );
}

function Why({ branch, commits, t }: { branch: string; commits: readonly ConflictCommit[]; t: ConflictsT }) {
  if (commits.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h4 className={cn(TERTIARY, 'break-words')}>{t('hunk.why', { branch })}</h4>
      <ul className="flex flex-col gap-1">
        {commits.map((commit) => (
          <li key={commit.hash} className="flex min-w-0 items-baseline gap-2 text-body text-[color:var(--color-text-primary)]">
            <span className="flex-none font-mono text-label text-[color:var(--color-text-tertiary)]">{commit.hash}</span>
            <span className="min-w-0 [overflow-wrap:anywhere]">{commit.subject}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One colliding file: each place with both sides' lines and the text before both, then both sides' reasons. */
function FileBlock({ pair, file, t }: { pair: ConflictPair; file: ConflictFile; t: ConflictsT }) {
  const sentence = fileSentence(t, { a: pair.a.branch, b: pair.b.branch }, file);
  return (
    <section data-testid="harness-conflicts-file" data-kind={file.kind} aria-label={file.path} className="flex min-w-0 flex-col gap-5 border-t border-[color:var(--color-border-soft)] pt-4">
      <h3 className="min-w-0 font-mono text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{file.path}</h3>
      {sentence !== null ? (
        <p className={cn(SECONDARY, 'max-w-[var(--measure-prose)]')}>{sentence}</p>
      ) : (
        <>
          {file.hunks.map((hunk) => (
            <div key={`${hunk.lineA}-${hunk.lineB}`} data-testid="harness-conflicts-place" className="flex min-w-0 flex-col gap-3">
              <div className={cn(TWO_SIDES, 'gap-y-3')}>
                <ConflictExcerpt label={`${pair.a.branch} · ${t('hunk.line', { line: hunk.lineA })}`} title={file.path} lines={hunk.a} more={hunk.moreA} />
                <ConflictExcerpt label={`${pair.b.branch} · ${t('hunk.line', { line: hunk.lineB })}`} title={file.path} lines={hunk.b} more={hunk.moreB} />
              </div>
              {hunk.before.length + hunk.moreBefore > 0 ? (
                <ConflictExcerpt label={t('hunk.before')} title={file.path} lines={hunk.before} more={hunk.moreBefore} />
              ) : null}
            </div>
          ))}
          {file.morePlaces.length > 0 ? (
            <div data-testid="harness-conflicts-more-places" className="flex flex-col gap-1">
              <p className={TERTIARY}>{t('note.cut', { count: file.morePlaces.length })}</p>
              {SIDES.map((side) => (
                <p key={side} className="text-label tabular-nums text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
                  <span className="font-mono">{pair[side].branch}</span>
                  {`: ${file.morePlaces.map((place) => (side === 'a' ? place.lineA : place.lineB)).join(', ')}`}
                </p>
              ))}
            </div>
          ) : null}
        </>
      )}
      <div className={cn(TWO_SIDES, 'gap-y-3')}>
        <Why branch={pair.a.branch} commits={file.commitsA} t={t} />
        <Why branch={pair.b.branch} commits={file.commitsB} t={t} />
      </div>
    </section>
  );
}

/**
 * The selected pair: who is on each side, the note for each session, and every colliding file. The
 * caller keys it by pair, so a copy's answer leaves with the selection. The clipboard is written
 * only on a press; the note is composed then, so it always quotes the lines on screen.
 */
export function ConflictPairDetail({ pair, titleId }: { pair: ConflictPair; titleId: string }) {
  const t = useTranslations('harnessConflicts');
  const harness = useTranslations('harness');
  const [copied, setCopied] = useState<Copied>(null);
  const sides = SIDES.filter((side) => !(pair.bIsBase && side === 'b'));
  const noteFor = (side: SideKey) => conflictNote(pair, side, t, harness);
  const copy = async (side: SideKey) => {
    const ok = await copyText(noteFor(side));
    setCopied({ side, ok });
  };
  return (
    <div data-testid="harness-conflicts-detail" className="flex min-w-0 flex-col gap-5">
      <h2 id={titleId} className="min-w-0 text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
        {t('pair.name', { a: pair.a.branch, b: pair.b.branch })}
      </h2>
      <div className={cn(TWO_SIDES, 'gap-y-6')}>
        {SIDES.map((side) => (
          <Side key={side} pair={pair} side={side} copied={copied} onCopy={(pressed) => void copy(pressed)} t={t} />
        ))}
      </div>
      <Disclosure summary={t('note.show')} summaryTestId="harness-conflicts-note-toggle">
        <div className="flex min-w-0 flex-col gap-3 pt-3">
          <p className={cn(SECONDARY, 'max-w-[var(--measure-prose)]')}>{t('note.reach')}</p>
          {sides.map((side) => (
            <div key={side} className="flex min-w-0 flex-col gap-1">
              <p className={cn(TERTIARY, 'break-words font-mono')}>{pair[side].branch}</p>
              <pre
                role="group"
                aria-label={t('copy.action', { branch: pair[side].branch })}
                data-testid={`harness-conflicts-note-${side}`}
                className="whitespace-pre-wrap rounded-chip bg-[color:var(--color-overlay-1)] px-3 py-2 [overflow-wrap:anywhere] font-mono text-label text-[color:var(--color-text-secondary)]"
              >
                {noteFor(side)}
              </pre>
            </div>
          ))}
        </div>
      </Disclosure>
      {pair.files.map((file) => (
        <FileBlock key={file.path} pair={pair} file={file} t={t} />
      ))}
    </div>
  );
}
