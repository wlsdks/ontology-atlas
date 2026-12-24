import { useId, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import type { ChangedLines as LineCounts, FinishedWork } from '@/shared/contract/git';
import { cn } from '@/shared/lib/cn';
import { pathName } from '@/shared/lib/path-name';
import { RowButton } from '@/shared/ui';
import { RowDisclosure } from '@/shared/ui/controls/row-disclosure';
import type { WorkFile, WorkFiles, WorkReading } from '../../model/last-work';
import { useMarkReason } from '../mark-reason';
import { ChangedLines } from './ChangedLines';

const UNCITED_SHOWN = 5;
const DIVIDED = 'border-t border-[color:var(--color-border-soft)] first:border-t-0';

export function LastWorkFiles({ work, files, reading, nameOf, onPress, onShowAll }: {
  work: FinishedWork;
  files: WorkFiles;
  reading: WorkReading;
  nameOf: (concept: string) => string;
  onPress: (path: string) => void;
  onShowAll: () => void;
}) {
  const t = useTranslations('changeBriefing.lastWork');
  const uncited = reading.showsAllUncited ? files.uncited : files.uncited.slice(0, UNCITED_SHOWN);
  const undrawn = files.uncited.length - uncited.length;
  const rowsOf = (rows: readonly WorkFile[]) => rows.map((file) => <FileRow key={file.path} work={work} file={file} nameOf={nameOf}
    isChosen={reading.chosen === file.path} isOpen={reading.open.includes(file.path)} onPress={() => onPress(file.path)} />);
  return <div className="min-w-0 overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]">
    {files.cited.length > 0 ? <FileGroup title={t('citedHeader')} count={files.cited.length} testId="last-work-cited">{rowsOf(files.cited)}</FileGroup> : null}
    {files.near.length > 0 ? <FileGroup title={t('nearHeader')} note={t('nearNote')} count={files.near.length} testId="last-work-near">{rowsOf(files.near)}</FileGroup> : null}
    {files.uncited.length > 0 ? <FileGroup title={t('uncitedHeader')} note={t('uncitedNote')} count={files.uncited.length} testId="last-work-uncited">
      {rowsOf(uncited)}
      {undrawn > 0 ? <li className={DIVIDED}>
        <RowButton size="sm" hoverInk="strong" hoverSurface="lift" data-testid="last-work-more" className="min-h-9 px-3 text-label" onClick={onShowAll}>{t('moreFiles', { count: undrawn })}</RowButton>
      </li> : null}
    </FileGroup> : null}
    {files.notLookedAt.length > 0 ? <FileGroup title={t('notLookedAtHeader')} note={t('notLookedAtNote')} count={files.notLookedAt.length} testId="last-work-not-looked-at">{rowsOf(files.notLookedAt)}</FileGroup> : null}
    {work.filesLeftOut > 0 ? <p data-testid="last-work-left-out" className={cn(DIVIDED, 'px-3 py-2.5 text-label text-[color:var(--color-text-tertiary)]')}>{t('leftOut', { count: work.filesLeftOut })}</p> : null}
  </div>;
}

function FileGroup({ title, note, count, testId, children }: { title: string; note?: string; count: number; testId: string; children: ReactNode }) {
  const headingId = useId();
  return <section aria-labelledby={headingId} data-testid={testId} className={DIVIDED}>
    <div className="flex min-h-10 items-center justify-between gap-3 px-3">
      <h3 id={headingId} className="text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{title}</h3>
      <span className="font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]">{count}</span>
    </div>
    {note ? <p className="px-3 pb-2.5 text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">{note}</p> : null}
    <ul className="border-t border-[color:var(--color-border-soft)]">{children}</ul>
  </section>;
}

function FileRow({ work, file, nameOf, isChosen, isOpen, onPress }: {
  work: FinishedWork; file: WorkFile; nameOf: (concept: string) => string; isChosen: boolean; isOpen: boolean; onPress: () => void;
}) {
  const t = useTranslations('changeBriefing.lastWork');
  const linesId = useId();
  const { folder, name } = pathName(file.path);
  const why = useMarkReason();
  const [first, ...others] = file.concepts;
  const reason = first === undefined ? null : why.short(first.reason);
  return <li data-testid="last-work-file" data-path={file.path} className={DIVIDED}>
    <RowButton aria-expanded={isOpen} aria-controls={linesId} hoverSurface="lift" title={file.path} onClick={onPress}
      className={cn('flex min-h-9 items-center gap-3 rounded-none px-3 py-1.5 text-left outline-offset-[-2px]', isChosen && 'bg-[color:var(--color-overlay-3)]')}>
      <span className="flex min-w-0 flex-1 items-baseline gap-2.5">
        {first === undefined ? <>
          <span className="max-w-[70%] flex-none truncate font-mono text-label text-[color:var(--color-text-primary)]">{name}</span>
          <span className="min-w-0 truncate font-mono text-label text-[color:var(--color-text-tertiary)] [direction:rtl]"><bdi>{folder.replace(/\/$/, '')}</bdi></span>
        </> : <>
          <span className="max-w-[60%] flex-none truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{nameOf(first.id)}{others.length > 0 ? ` ${t('otherConcepts', { count: others.length })}` : ''}</span>
          <span className="min-w-0 truncate font-mono text-label text-[color:var(--color-text-tertiary)]">{name}</span>
          {reason ? <span data-testid="mark-reason" className="flex-none text-label text-[color:var(--color-text-tertiary)]">{reason}</span> : null}
        </>}
      </span>
      <Counts lines={file.lines} />
    </RowButton>
    <RowDisclosure open={isOpen} id={linesId} className="border-t border-[color:var(--color-border-soft)]">
      <ChangedLines work={work} path={file.path} />
    </RowDisclosure>
  </li>;
}

function Counts({ lines }: { lines: LineCounts | null }) {
  const t = useTranslations('changeBriefing.lastWork');
  if (lines === null) return null;
  return <>
    <span aria-hidden className="grid flex-none grid-cols-[2.75rem_2.75rem] text-right font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]">
      <span>+{lines.added}</span><span>-{lines.removed}</span>
    </span>
    <span className="sr-only">{t('lineCounts', { added: lines.added, removed: lines.removed })}</span>
  </>;
}
