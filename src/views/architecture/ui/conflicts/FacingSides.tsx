import { Fragment, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { ConflictCommit, ConflictFile, ConflictPair } from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { cn } from '@/shared/lib/cn';
import { Button, Disclosure } from '@/shared/ui';

import { BranchMark } from './BranchMark';
import type { Hue } from './branch-rows';
import { CodeSide } from './CodeSide';
import { conflictNote } from './conflict-note';
import { fileSentence, SIDES, toolLabel, type ConflictsT, type SideKey } from './conflict-text';
import { GUTTER } from './page-gutter';

const SECONDARY = 'text-pretty text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]';
const DIVIDER = 'border-[color:var(--color-divider)]';
/** Two columns once each still holds a line of code; under that the whole of one side stands over the other. */
const TWO_SIDES = 'grid grid-cols-[minmax(0,1fr)] @min-[45rem]/conflict:grid-cols-2';
const STACKED: Record<SideKey, string> = { a: '@max-[45rem]/conflict:order-1', b: '@max-[45rem]/conflict:order-2' };
const ACROSS = '@min-[45rem]/conflict:col-span-2 @max-[45rem]/conflict:order-3';
/** Carries the rule between the sides past what only the left one has. */
const RIGHT_FILLER = cn('@min-[45rem]/conflict:border-l @max-[45rem]/conflict:hidden', DIVIDER);
const INSET: Record<SideKey, string> = {
  a: cn(GUTTER.left, 'pr-6 @max-[45rem]/conflict:pr-10'),
  b: cn('pl-6 @max-[45rem]/conflict:pl-10', GUTTER.right, '@min-[45rem]/conflict:border-l', DIVIDER),
};
const CODE_INSET: Record<SideKey, string> = {
  a: GUTTER.code,
  b: cn('@max-[45rem]/conflict:pl-6 @min-[45rem]/conflict:border-l', DIVIDER),
};
/** Files whose tabs stand open; a merge that clashes in dozens keeps the rest behind one press. */
const FILE_TABS = 8;

type Copied = { side: SideKey; ok: boolean } | null;

/** One side of the conflict: its branch, why it changed the file, what the comparison left out, and its note. */
function SideHead({ pair, side, commits, hue, copied, onCopy, onOpenWork, t }: {
  pair: ConflictPair;
  side: SideKey;
  commits: readonly ConflictCommit[];
  hue: Hue | null;
  copied: Copied;
  onCopy: (side: SideKey) => void;
  onOpenWork: (worktreePath: string) => void;
  t: ConflictsT;
}) {
  const { branch, path, agent, inProgress, uncommittedFiles } = pair[side];
  const isBase = pair.bIsBase && side === 'b';
  const mine = copied?.side === side ? copied : null;
  return (
    <div data-testid="harness-conflicts-side" data-side={side} className={cn('flex min-w-0 flex-col gap-1 pt-3.5', INSET[side], STACKED[side], side === 'b' && '@max-[45rem]/conflict:mt-6 @max-[45rem]/conflict:border-t')}>
      <div className="flex min-h-[var(--control-h-sm)] min-w-0 items-center gap-2.5">
        {agent && hue !== null ? (
          <>
            <BranchMark tool={agent} hue={hue} />
            <span className="sr-only">{t('holder.live', { tool: toolLabel(agent) })}</span>
          </>
        ) : null}
        <h3 title={path ?? undefined} className="min-w-0 flex-1 font-mono text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
          {branch}
        </h3>
        {agent && path !== null ? (
          <Button variant="outline" size="sm" className="shrink-0" data-testid={`harness-conflicts-work-${side}`} aria-label={t('work.action', { branch })} onClick={() => onOpenWork(path)}>
            {t('work.open')}
          </Button>
        ) : null}
        {isBase ? null : (
          <Button variant="outline" size="sm" className="shrink-0" data-testid={`harness-conflicts-copy-${side}`} aria-label={t('copy.action', { branch })} onClick={() => onCopy(side)}>
            {t('copy.note')}
          </Button>
        )}
      </div>
      {commits[0] ? (
        <p title={commits.map(({ hash, subject }) => `${hash} ${subject}`).join('\n')} className="text-body-lg text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
          {commits[0].subject}
        </p>
      ) : null}
      {isBase ? <p className={SECONDARY}>{t('side.base', { base: branch })}</p> : null}
      {inProgress ? <p className={SECONDARY}>{t('side.inProgress')}</p> : null}
      {uncommittedFiles > 0 ? <p className={SECONDARY}>{t('side.uncommitted', { count: uncommittedFiles })}</p> : null}
      {isBase ? null : (
        /* Always mounted, so the answer to a press is announced where the press was. */
        <p role="status" data-testid={`harness-conflicts-copied-${side}`} className={cn(SECONDARY, 'empty:hidden', mine?.ok === false && 'text-[color:var(--color-status-warning)]')}>
          {mine === null
            ? null
            : !mine.ok
              ? t('copy.failed')
              : agent
                ? t('copy.done', { tool: toolLabel(agent), branch })
                : t('copy.doneNoSession', { path: path ?? '' })}
        </p>
      )}
    </div>
  );
}

function FileTabs({ files, chosen, onChoose, t }: { files: readonly ConflictFile[]; chosen: ConflictFile; onChoose: (path: string) => void; t: ConflictsT }) {
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? files : files.slice(0, FILE_TABS);
  const tab = 'flex min-h-8 max-w-full items-center rounded-card px-3 py-1 text-left text-body transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]';
  const quiet = 'text-[color:var(--color-text-secondary)] hover:bg-[color:var(--color-overlay-2)]';
  return (
    <div data-testid="harness-conflicts-files" className={cn('flex flex-wrap items-center gap-1 pt-6 pb-3', GUTTER.x)}>
      {shown.map(({ path }) => {
        const isChosen = path === chosen.path;
        return (
          <button
            key={path}
            type="button"
            aria-pressed={isChosen}
            data-testid="harness-conflicts-file-tab"
            onClick={() => onChoose(path)}
            className={cn(tab, 'font-mono [overflow-wrap:anywhere]', isChosen ? 'bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-primary)]' : quiet)}
          >
            {path}
          </button>
        );
      })}
      {shown.length < files.length ? (
        <button type="button" onClick={() => setIsWhole(true)} className={cn(tab, quiet)}>
          {t('map.more', { count: files.length - shown.length })}
        </button>
      ) : null}
    </div>
  );
}

function Places({ pair, file, hueOf, t }: { pair: ConflictPair; file: ConflictFile; hueOf: (branch: string) => Hue | null; t: ConflictsT }) {
  return (
    <>
      {file.hunks.map((hunk) => {
        const sides = { a: { start: hunk.lineA, lines: hunk.a, more: hunk.moreA }, b: { start: hunk.lineB, lines: hunk.b, more: hunk.moreB } };
        return (
          <Fragment key={`${hunk.lineA}-${hunk.lineB}`}>
            {SIDES.map((side) => (
              <div key={side} data-testid={side === 'a' ? 'harness-conflicts-place' : undefined} className={cn('min-w-0 pt-3', CODE_INSET[side], STACKED[side])}>
                <CodeSide {...sides[side]} path={file.path} before={hunk.before} hue={hueOf(pair[side].branch)} label={`${pair[side].branch} · ${t('hunk.line', { line: sides[side].start })}`} />
              </div>
            ))}
            {hunk.before.length + hunk.moreBefore > 0 ? (
              <>
                <div className={cn('min-w-0 pt-1', INSET.a, STACKED.a)}>
                  <Disclosure summary={t('hunk.before')} summaryTestId="harness-conflicts-before">
                    <CodeSide path={file.path} lines={hunk.before} more={hunk.moreBefore} label={t('hunk.before')} />
                  </Disclosure>
                </div>
                <div className={RIGHT_FILLER} />
              </>
            ) : null}
          </Fragment>
        );
      })}
      {file.morePlaces.length > 0
        ? SIDES.map((side) => (
            <div key={side} data-testid={side === 'a' ? 'harness-conflicts-more-places' : undefined} className={cn('flex min-w-0 flex-col gap-1 pt-3 text-label tabular-nums text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]', INSET[side], STACKED[side])}>
              <p className="text-[color:var(--color-text-tertiary)]">{t('note.cut', { count: file.morePlaces.length })}</p>
              <p>{file.morePlaces.map((place) => (side === 'a' ? place.lineA : place.lineB)).join(', ')}</p>
            </div>
          ))
        : null}
    </>
  );
}

/**
 * The chosen conflict under the map: a tab for each file, then both versions of the same lines face to face.
 * The caller keys it by pair, so a copy's answer leaves with the choice. The clipboard is written only on a
 * press; the note is composed then, so it always quotes the lines on screen.
 */
export function FacingSides({ pair, isOnly, hues, onOpenWork }: { pair: ConflictPair; /** The drawing above names its one file already. */ isOnly: boolean; hues: ReadonlyMap<string, Hue>; onOpenWork: (worktreePath: string) => void }) {
  const t = useTranslations('harnessConflicts');
  const harness = useTranslations('harness');
  const [copied, setCopied] = useState<Copied>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const namesFiles = pair.files.length > 1 || (!isOnly && pair.files.length > 0);
  const file = pair.files.find(({ path }) => path === chosen) ?? pair.files[0];
  const noted = SIDES.filter((side) => !(pair.bIsBase && side === 'b'));
  const noteFor = (side: SideKey) => conflictNote(pair, side, t, harness);
  const copy = async (side: SideKey) => setCopied({ side, ok: await copyText(noteFor(side)) });
  const hueOf = (branch: string) => hues.get(branch) ?? null;
  const sentence = file ? fileSentence(t, { a: pair.a.branch, b: pair.b.branch }, file) : null;
  return (
    <>
      {file && namesFiles ? <FileTabs files={pair.files} chosen={file} onChoose={setChosen} t={t} /> : null}
      <section data-testid="harness-conflicts-pane" aria-label={t('pair.name', { a: pair.a.branch, b: pair.b.branch })} className={cn('flex grow flex-col border-t bg-[color:var(--color-panel)]', DIVIDER, !namesFiles && 'mt-6')}>
        <p data-testid="harness-conflicts-how" className={cn('pt-4', SECONDARY, GUTTER.x)}>{pair.bIsBase ? t('copy.howBase', { branch: pair.a.branch }) : t('copy.how')}</p>
        <div data-testid="harness-conflicts-file" data-kind={file?.kind} className={TWO_SIDES}>
          {SIDES.map((side) => (
            <SideHead key={side} pair={pair} side={side} commits={(side === 'a' ? file?.commitsA : file?.commitsB) ?? []} hue={hueOf(pair[side].branch)} copied={copied} onCopy={(pressed) => void copy(pressed)} onOpenWork={onOpenWork} t={t} />
          ))}
          {sentence !== null ? <p className={cn('pt-4', SECONDARY, GUTTER.x, ACROSS)}>{sentence}</p> : file ? <Places pair={pair} file={file} hueOf={hueOf} t={t} /> : null}
        </div>
        <div className={cn(TWO_SIDES, 'grow')}>
          <div className={cn('pt-6 pb-[var(--page-bottom-breath)]', GUTTER.x)}>
            <Disclosure summary={t('note.show')} summaryTestId="harness-conflicts-note-toggle">
              <div className="flex min-w-0 flex-col gap-3 pt-3">
                <p className={SECONDARY}>{t('note.reach')}</p>
                {noted.map((side) => (
                  <div key={side} className="flex min-w-0 flex-col gap-1">
                    <p className="font-mono text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{pair[side].branch}</p>
                    <pre role="group" aria-label={t('copy.action', { branch: pair[side].branch })} data-testid={`harness-conflicts-note-${side}`} className="rounded-chip bg-[color:var(--color-overlay-1)] px-3 py-2 font-mono text-label whitespace-pre-wrap text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
                      {noteFor(side)}
                    </pre>
                  </div>
                ))}
              </div>
            </Disclosure>
          </div>
          <div className={RIGHT_FILLER} />
        </div>
      </section>
    </>
  );
}
