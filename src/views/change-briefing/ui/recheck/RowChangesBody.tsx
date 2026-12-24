import { useId, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ChangeSince, RecheckDiff } from '@/shared/lib/git/tauri-recheck';
import { cn } from '@/shared/lib/cn';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { Button, RowButton } from '@/shared/ui';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { changeWithoutLines, patchLines } from '../../model/patch-lines';
import type { ChangedFile, RowChanges } from '../../model/recheck-changes';
import { useRecheckLines } from '../../model/use-recheck-lines';
import { LineCounts } from '../code-lines/LineCounts';
import { PatchBody } from '../code-lines/PatchBody';
import { shortDate } from './recheck-copy';

const COMMITS_SHOWN = 5;
const FILES_SHOWN = 5;
const LINES_SHOWN = 24;
const DIVIDED = 'border-t border-[color:var(--color-border-soft)]';
const NOTE = 'px-3 py-2.5 text-label text-[color:var(--color-text-secondary)]';
const MORE = 'min-h-8 px-3 text-label';

/** What the code behind one concept did since a person last checked it: its commits, then the lines of each file. */
export function RowChangesBody({ changes }: { changes: RowChanges }) {
  const t = useTranslations('changeBriefing.recheck');
  const { lines, isRead } = useRecheckLines(changes);
  return <div data-testid="recheck-changes">
    <Commits commits={changes.commits} isRead={changes.areCommitsRead} />
    {isRead ? <Files files={changes.files} lines={lines} /> : <p role="status" className={cn(NOTE, DIVIDED, 'mt-2')}>{t('linesReading')}</p>}
  </div>;
}

function Commits({ commits, isRead }: { commits: readonly ChangeSince[] | null; isRead: boolean }) {
  const t = useTranslations('changeBriefing.recheck');
  const locale = useLocale();
  const [showsAll, setShowsAll] = useState(false);
  if (commits === null) return <p className={NOTE}>{isRead ? t('commitsUnread') : '…'}</p>;
  const shown = showsAll ? commits : commits.slice(0, COMMITS_SHOWN);
  return <>
    <p className="px-3 pt-3 pb-1 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t('commitsSince', { count: commits.length })}</p>
    <ul>
      {shown.map(({ commit, subject, committedAt }) => <li key={commit} data-testid="recheck-commit" className="grid min-h-7 grid-cols-[minmax(0,1fr)_4rem_4rem] items-center gap-3 px-3 py-1 text-label">
        <span className="truncate text-[color:var(--color-text-secondary)]" title={subject}>{subject}</span>
        <span className="text-right whitespace-nowrap text-[color:var(--color-text-tertiary)]">{shortDate(locale, new Date(committedAt))}</span>
        <span className="text-right font-mono text-[color:var(--color-text-tertiary)]">{commit.slice(0, 8)}</span>
      </li>)}
    </ul>
    {commits.length > shown.length ? <RowButton size="sm" hoverInk="strong" className={MORE} onClick={() => setShowsAll(true)}>{t('moreCommits', { count: commits.length - shown.length })}</RowButton> : null}
  </>;
}

function Files({ files, lines }: { files: readonly ChangedFile[]; lines: readonly RecheckDiff[] | null }) {
  const t = useTranslations('changeBriefing');
  const [showsAll, setShowsAll] = useState(false);
  const [first] = files;
  const [open, setOpen] = useState<readonly string[]>([first!.path]);
  if (files.length === 1) return <FileLines file={first!} read={lines?.[0] ?? null} />;
  const shown = showsAll ? files : files.slice(0, FILES_SHOWN);
  const toggle = (path: string) => setOpen(open.includes(path) ? open.filter((other) => other !== path) : [...open, path]);
  return <>
    <p className={cn(DIVIDED, 'mt-2 px-3 py-2 text-label text-[color:var(--color-text-tertiary)]')}>{t('recheck.filesSince', { count: files.length })}</p>
    {shown.map((file, at) => <FileLines key={file.path} file={file} read={lines?.[at] ?? null} isOpen={open.includes(file.path)} onToggle={() => toggle(file.path)} />)}
    {files.length > shown.length ? <RowButton size="sm" hoverInk="strong" className={cn(DIVIDED, MORE)} onClick={() => setShowsAll(true)}>{t('lastWork.moreFiles', { count: files.length - shown.length })}</RowButton> : null}
  </>;
}

/** One changed file: its path and counts, the name the document still has, and its lines. Without `onToggle` it stands open. */
function FileLines({ file, read, isOpen = true, onToggle }: { file: ChangedFile; read: RecheckDiff | null; isOpen?: boolean; onToggle?: () => void }) {
  const t = useTranslations('changeBriefing.recheck');
  const linesId = useId();
  const counts = useMemo(() => countsOf(read), [read]);
  const [citedAs] = file.earlierNames;
  const Mark = isOpen ? ChevronDown : ChevronRight;
  const head = <>
    <span data-testid="recheck-changed-path" className="min-w-0 flex-1 font-mono text-label text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{file.path}</span>
    <LineCounts lines={counts} />
  </>;
  const body = <>
    {citedAs === undefined ? null : <p data-testid="recheck-cited-as" className="px-3 pb-2.5 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere] [word-break:keep-all]">
      {t.rich('citedAs', { path: citedAs, code: (path) => <span className="font-mono">{path}</span> })}
    </p>}
    <Lines read={read} />
  </>;
  if (!onToggle) return <div className={cn(DIVIDED, 'mt-2')}><div className="flex min-h-9 items-center gap-3 px-3 py-1.5">{head}</div>{body}</div>;
  return <div className={DIVIDED}>
    <RowButton aria-expanded={isOpen} aria-controls={linesId} hoverSurface="lift" onClick={onToggle} className="flex min-h-9 items-center gap-3 rounded-none px-3 py-1.5 text-left outline-offset-[-2px]"><Mark size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]" />{head}</RowButton>
    <RowDisclosure open={isOpen} id={linesId}>{body}</RowDisclosure>
  </div>;
}

function Lines({ read }: { read: RecheckDiff | null }) {
  const t = useTranslations('changeBriefing');
  const [showsAll, setShowsAll] = useState(false);
  if (read?.refused) return <p className={NOTE}>{t('patchWithheld')}</p>;
  if (read === null || read.diff === null) return <div role="status" className={cn(NOTE, 'flex items-center justify-between gap-4')}>
    <p>{t('lastWork.linesUnread')}</p>
    <Button variant="outline" size="sm" onClick={() => void lookAtGitAgain()}>{t('patchRetry')}</Button>
  </div>;
  if (/^Binary files /m.test(read.diff)) return <p className={NOTE}>{t('patchBinary')}</p>;
  if (patchLines(read.diff).length === 0) return <p className={NOTE}>{t(changeWithoutLines(read.diff) === 'added' ? 'lastWork.newEmpty' : 'recheck.linesSame')}</p>;
  return <PatchBody patch={read.diff} previewed={LINES_SHOWN} showsAll={showsAll} onShowsAll={setShowsAll}
    cutNote={read.cut ? (count) => t('recheck.linesCut', { count }) : undefined} testId="recheck-lines" />;
}

/** The lines a whole diff adds and removes; `null` for one that is cut or not shown, whose counts would be wrong. */
function countsOf(read: RecheckDiff | null) {
  if (!read || read.cut || read.diff === null) return null;
  const lines = patchLines(read.diff);
  const count = (kind: 'added' | 'removed') => lines.filter((line) => line.kind === kind).length;
  return lines.length === 0 ? null : { added: count('added'), removed: count('removed') };
}
