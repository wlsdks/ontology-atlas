import { useId, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';
import type { RecheckDiff } from '@/shared/lib/git/tauri-recheck';
import { cn } from '@/shared/lib/cn';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { Button, RowButton } from '@/shared/ui';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import { changeWithoutLines, patchLines } from '../../model/patch-lines';
import type { ChangedFile, RowChanges } from '../../model/recheck-changes';
import { useRecheckLines } from '../../model/use-recheck-lines';
import { LineCounts } from '../code-lines/LineCounts';
import { PatchBody } from '../code-lines/PatchBody';
import { OpenMark } from './CitedPlaces';
import { EVIDENCE_GUTTER, PART, PART_HEAD } from './code-question-layout';

const FILES_SHOWN = 5;
const LINES_SHOWN = 24;
const NOTE = `${EVIDENCE_GUTTER} py-2.5 text-body text-[color:var(--color-text-secondary)]`;

/** Every changed line of the files behind one concept, for a document that does not say which lines it is about. */
export function ChangedFiles({ changes }: { changes: RowChanges }) {
  const t = useTranslations('changeBriefing.recheck');
  const { lines, isRead } = useRecheckLines(changes);
  return <div data-testid="recheck-changes">
    {isRead ? <Files files={changes.files} lines={lines} /> : <p role="status" className={NOTE}>{t('linesReading')}</p>}
  </div>;
}

function Files({ files, lines }: { files: readonly ChangedFile[]; lines: readonly RecheckDiff[] | null }) {
  const t = useTranslations('changeBriefing');
  const [showsAll, setShowsAll] = useState(false);
  const [first] = files;
  const [open, setOpen] = useState<readonly string[]>([first!.path]);
  const shown = showsAll ? files : files.slice(0, FILES_SHOWN);
  const toggle = (path: string) => setOpen(open.includes(path) ? open.filter((other) => other !== path) : [...open, path]);
  return <>
    {files.length > 1 ? <h4 className={cn(EVIDENCE_GUTTER, PART, 'flex min-h-10 items-center text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]')}>{t('recheck.filesSince', { count: files.length })}</h4> : null}
    {shown.map((file, at) => <FileLines key={file.path} file={file} read={lines?.[at] ?? null} isOpen={open.includes(file.path)} onToggle={() => toggle(file.path)} />)}
    {files.length > shown.length ? <RowButton size="sm" hoverInk="strong" className={cn(EVIDENCE_GUTTER, 'min-h-10 text-body')} onClick={() => setShowsAll(true)}>{t('lastWork.moreFiles', { count: files.length - shown.length })}</RowButton> : null}
  </>;
}

/** One changed file: its path and counts, the name the document still has, and its lines. */
function FileLines({ file, read, isOpen, onToggle }: { file: ChangedFile; read: RecheckDiff | null; isOpen: boolean; onToggle: () => void }) {
  const t = useTranslations('changeBriefing.recheck');
  const linesId = useId();
  const counts = useMemo(() => countsOf(read), [read]);
  const [citedAs] = file.earlierNames;
  return <div className={PART}>
    <RowButton aria-expanded={isOpen} aria-controls={linesId} hoverSurface="lift" onClick={onToggle} className={cn(PART_HEAD, 'flex items-center gap-2.5 py-1.5')}>
      <OpenMark isOpen={isOpen} />
      <span data-testid="recheck-changed-path" className="min-w-0 flex-1 font-mono text-label text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{file.path}</span>
      <LineCounts lines={counts} />
    </RowButton>
    <RowDisclosure open={isOpen} id={linesId}>
      {citedAs === undefined ? null : <p data-testid="recheck-cited-as" className={cn(EVIDENCE_GUTTER, 'pb-2.5 text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere] [word-break:keep-all]')}>
        {t.rich('citedAs', { path: citedAs, code: (path) => <span className="font-mono">{path}</span> })}
      </p>}
      <Lines read={read} />
    </RowDisclosure>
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
  return <PatchBody isNumbered patch={read.diff} previewed={LINES_SHOWN} showsAll={showsAll} onShowsAll={setShowsAll}
    cutNote={read.cut ? (count) => t('recheck.linesCut', { count }) : undefined} testId="recheck-lines" />;
}

/** The lines a whole diff adds and removes; `null` for one that is cut or not shown, whose counts would be wrong. */
function countsOf(read: RecheckDiff | null) {
  if (!read || read.cut || read.diff === null) return null;
  const lines = patchLines(read.diff);
  const count = (kind: 'added' | 'removed') => lines.filter((line) => line.kind === kind).length;
  return lines.length === 0 ? null : { added: count('added'), removed: count('removed') };
}
