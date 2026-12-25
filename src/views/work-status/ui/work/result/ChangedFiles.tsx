import { useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { ChangedFile, NotCounted, PlaceOf } from '@/shared/contract/work-changes';
import { cn } from '@/shared/lib/cn';

import { arrange, linesOf, MOST_FILES_OF_PART, overlapsOf, sizeOf, splitParts, sumOf, type LineSum, type Part, type PartsOrder, type ReadChanges } from '../../../model/work/changed-parts';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { ADDED_CLASS, REMOVED_CLASS, useLineFigures } from '../Lines';
import { OverlapGlyph } from '../OverlapGlyph';
import { FOCUS_CLASS } from '../work-classes';

const JUST_NOW_MS = 60_000;
const OVERLAPS_SHOWN = 2;
const BAR_PX = 61;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|heic|ico|bmp|tiff?|icns)$/i;

const ROW_CLASS = 'grid w-full flex-none grid-cols-[minmax(0,1fr)_2.75rem_2.75rem_4.5rem] items-center gap-x-1 px-4 text-left text-label leading-label tabular-nums';
const FILE_CLASS = 'min-w-0 truncate font-terminal text-code leading-code text-[color:var(--color-text-secondary)] [font-variant-ligatures:none]';
const SAID_CLASS = 'flex min-h-10 flex-none items-center px-4 py-2.5 text-body leading-body text-[color:var(--color-text-secondary)]';

const lastOf = (path: string) => path.split('/').at(-1) ?? path;

/** Added and removed on the one scale of the panel, `most` lines wide at its longest. */
function Bar({ sum: { added, removed }, most }: { sum: LineSum; most: number }) {
  if (added + removed === 0) return <span />;
  const widthOf = (count: number) => (count === 0 ? 0 : Math.max(2, (count * BAR_PX) / most));
  return (
    <svg aria-hidden width="62" height="5" className="ml-2.5 overflow-visible">
      {added > 0 ? <rect width={widthOf(added)} height="5" rx="1" className="fill-[var(--terminal-green)]" /> : null}
      {removed > 0 ? <rect x={added > 0 ? widthOf(added) + 1 : 0} width={widthOf(removed)} height="5" rx="1" className="fill-[var(--terminal-red)]" /> : null}
    </svg>
  );
}

/** The two figure columns and the bar that every row ends in. */
function Figures({ sum, most }: { sum: LineSum; most: number | null }) {
  const { added, removed } = useLineFigures()(sum);
  return (
    <>
      <span className={cn('text-right', ADDED_CLASS)}>{added}</span>
      <span className={cn('text-right', REMOVED_CLASS)}>{removed}</span>
      {most === null ? <span /> : <Bar sum={sum} most={most} />}
    </>
  );
}

function FileRow({ file, name, isNow, most, isInPart }: { file: ChangedFile; name: string; isNow: boolean; most: number; isInPart?: boolean }) {
  const t = useTranslations('workStatus.startWork.pane');
  const { lines, how, path } = file;
  const uncounted = (why: NotCounted) => (why === 'secret-name' ? { word: t('notRead'), why: t('noText') } : { word: t('notCounted'), why: t('notCountedWhy') });
  const instead = lines.kind === 'counted' ? null : lines.kind === 'binary' ? { word: t(IMAGE.test(path) ? 'image' : 'binary'), why: undefined } : uncounted(lines.why);
  const note = how.kind === 'deleted' ? t('deleted') : isNow ? t('now') : null;
  return (
    <li data-testid="work-file" data-path={path} className={cn(ROW_CLASS, 'h-5.5', isInPart && 'pl-8.5')}>
      <span className="flex min-w-0 gap-2" title={how.kind === 'renamed' ? `${how.before} → ${path}` : path}>
        <span className={FILE_CLASS}>{name}</span>
        {note ? <span className="flex-none text-[color:var(--color-text-tertiary)]">{note}</span> : null}
      </span>
      {instead ? <span className="col-span-2 truncate text-right text-[color:var(--color-text-tertiary)]" title={instead.why}>{instead.word}</span> : <Figures sum={linesOf(file)} most={most} />}
    </li>
  );
}

/** A file by its last name, with its folder before it where two of the names would read the same. */
function namesOf(files: readonly ChangedFile[]): (file: ChangedFile) => string {
  const count = new Map<string, number>();
  for (const { path } of files) count.set(lastOf(path), (count.get(lastOf(path)) ?? 0) + 1);
  return ({ path }) => ((count.get(lastOf(path)) ?? 0) > 1 ? path.split('/').slice(-2).join('/') : lastOf(path));
}

/** A concept by its title, a folder by its last name, or by its whole path where two would read the same. */
function usePlaceName(places: readonly PlaceOf[], titleOf: (note: string) => string): (of: PlaceOf) => string {
  const t = useTranslations('workStatus.startWork.pane');
  const plain = (of: PlaceOf) => {
    if (of.kind === 'folder') return of.folder === '' ? t('top') : t('folderOf', { name: lastOf(of.folder) });
    return of.kind === 'concept' ? titleOf(of.note) : t('folderOf', { name: titleOf(of.note) });
  };
  const count = new Map<string, number>();
  for (const of of places) count.set(plain(of), (count.get(plain(of)) ?? 0) + 1);
  return (of) => (of.kind !== 'concept' && of.folder !== '' && count.get(plain(of))! > 1 ? of.folder : plain(of));
}

function PartRow({ part, name, most, isOpen, isJustNow, onPress }: { part: Part; name: string; most: number; isOpen: boolean; isJustNow: (file: ChangedFile) => boolean; onPress: () => void }) {
  const t = useTranslations('workStatus.startWork.pane');
  const files = isOpen ? part.files.slice(0, MOST_FILES_OF_PART) : [];
  const hidden = isOpen ? part.files.slice(MOST_FILES_OF_PART) : [];
  const deleted = hidden.filter(({ how }) => how.kind === 'deleted').length;
  const fileName = namesOf(part.files);
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  return (
    <li data-testid="work-part" data-part={part.key}>
      <button type="button" aria-expanded={isOpen} title={name} onClick={onPress} className={cn(ROW_CLASS, 'h-7 text-body leading-body transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        <span className="flex min-w-0 items-center gap-2">
          <Chevron size={10} strokeWidth={3} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
          <span className={cn('truncate', isOpen ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
        </span>
        <Figures sum={part} most={most} />
      </button>
      {isOpen ? (
        <ul>
          {files.map((file) => <FileRow key={file.path} file={file} name={fileName(file)} isNow={isJustNow(file)} most={most} isInPart />)}
          {hidden.length > 0 ? (
            <li data-testid="work-files-more" className={cn(ROW_CLASS, 'h-5.5 pl-8.5')}>
              <span className="truncate text-[color:var(--color-text-tertiary)]">{deleted > 0 ? t('moreDeleted', { count: hidden.length, deleted }) : t('more', { count: hidden.length })}</span>
              <Figures sum={sumOf(hidden.map(linesOf))} most={most} />
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}

function OverlapLines({ read, taskName, placeName }: { read: ReadChanges; taskName: (task: string) => string | null; placeName: (of: PlaceOf) => string }) {
  const t = useTranslations('workStatus.startWork.pane.overlap');
  const overlaps = overlapsOf(read, taskName);
  const said = ({ paths, of }: (typeof overlaps)[number]) => {
    const [path] = paths;
    if (path === undefined) return t('part', { part: placeName(of) });
    if (paths.length > 1) return t('files', { count: paths.length });
    return t.rich('file', { path: lastOf(path), file: (inner: ReactNode) => <span className="font-terminal text-code">{inner}</span> });
  };
  const more = overlaps.length - OVERLAPS_SHOWN;
  if (overlaps.length === 0) return null;
  return (
    <ul className="flex-none px-4 pb-2.5 text-body leading-body text-[color:var(--color-text-primary)]">
      {overlaps.slice(0, OVERLAPS_SHOWN).map((overlap) => (
        <li key={overlap.task} data-testid="work-overlap" className="flex gap-2">
          <span className="mt-0.75"><OverlapGlyph /></span>
          <span className="min-w-0 flex-1">
            <span className="block wrap-anywhere">{said(overlap)}</span>
            <span title={overlap.name} className="block truncate text-[color:var(--color-text-secondary)]">{overlap.name}</span>
          </span>
        </li>
      ))}
      {more > 0 ? <li className="pl-5.5 text-[color:var(--color-text-secondary)]">{t('rest', { count: more })}</li> : null}
    </ul>
  );
}

export interface ChangedFilesProps {
  read: TaskChangesRead | null;
  /** Another task's name; `null` for one the list does not hold. */
  taskName: (task: string) => string | null;
  /** The title of a concept by its note. */
  titleOf: (note: string) => string;
  nowMs: number;
  /** A terminal under the files keeps its head and twelve rows. */
  isOverTerminal: boolean;
}

/** The files a task changed, or why they are not known. */
export function ChangedFiles({ read, ...names }: ChangedFilesProps) {
  const t = useTranslations('workStatus.startWork');
  if (read === null) return <p data-testid="work-changes-said" className={SAID_CLASS}>{t('pane.reading')}</p>;
  if (read.kind === 'read') return read.total.files === 0 ? <p data-testid="work-changes-said" className={SAID_CLASS}>{t(read.total.extent === 'whole' ? 'pane.none' : 'pane.noneFound')}</p> : <Files read={read} {...names} />;
  const said = read.kind === 'not-read' ? t(`pane.unread.${read.why}`) : read.why === 'not-granted' ? t('place.notGranted') : read.why === 'no-repository' ? t('place.repositoryNotFound') : t('pane.unread.unreadable');
  return <p data-testid="work-changes-said" className={SAID_CLASS}>{said}</p>;
}

function Files({ read, taskName, titleOf, nowMs, isOverTerminal }: Omit<ChangedFilesProps, 'read'> & { read: ReadChanges }) {
  const t = useTranslations('workStatus.startWork.pane');
  const [held, setHeld] = useState<PartsOrder | null>(null);
  const { parts, order } = arrange(read, held);
  if (order !== held) setHeld(order);
  // The largest part is open until the person presses one; a press on the open one closes it.
  const [pressed, setPressed] = useState<{ key: string | null } | null>(null);
  const [isUnfolded, setIsUnfolded] = useState(false);
  const chosen = pressed ? pressed.key : (parts[0]?.key ?? null);
  const placeName = usePlaceName(parts.map(({ of }) => of), titleOf);
  const { total } = read;

  const split = splitParts(parts, chosen);
  const shown = isUnfolded ? parts : split.shown;
  const rest = isUnfolded ? [] : split.rest;
  const restSum = sumOf(rest);
  const most = Math.max(1, ...(order.isLong ? [...parts, restSum] : read.files.map(linesOf)).map(sizeOf));
  const newest = read.files.find(({ changedAt }) => changedAt !== null) ?? null;
  const isJustNow = (file: ChangedFile) => file === newest && nowMs - Date.parse(file.changedAt!) < JUST_NOW_MS;
  return (
    <section data-testid="work-changes" aria-label={t('total', { count: total.files })} className={cn('flex min-h-0 flex-none flex-col', isOverTerminal ? 'max-h-[calc(100%-16.75rem)]' : 'max-h-[calc(100%-2rem)]')}>
      <div data-testid="work-changes-total" className={cn(ROW_CLASS, 'h-10')}>
        <span className="truncate text-body leading-body text-[color:var(--color-text-secondary)]">{t(total.extent === 'whole' ? 'total' : 'atLeast', { count: total.files })}</span>
        <Figures sum={total} most={null} />
      </div>
      <div className="min-h-0 overflow-y-auto overscroll-contain pb-2.5">
        <OverlapLines read={read} taskName={taskName} placeName={placeName} />
        {order.isLong ? (
          <>
            {newest ? <ul data-testid="work-newest" className="pb-1.5"><FileRow file={newest} name={lastOf(newest.path)} isNow={isJustNow(newest)} most={most} /></ul> : null}
            <ul>
              {shown.map((part) => (
                <PartRow
                  key={part.key}
                  part={part}
                  name={placeName(part.of)}
                  most={most}
                  isOpen={part.key === chosen}
                  isJustNow={isJustNow}
                  onPress={() => {
                    setPressed({ key: part.key === chosen ? null : part.key });
                    setIsUnfolded(false);
                  }}
                />
              ))}
            </ul>
            {rest.length > 0 ? (
              <button type="button" data-testid="work-parts-rest" onClick={() => setIsUnfolded(true)} className={cn(ROW_CLASS, 'h-7 text-body leading-body transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
                <span className="truncate pl-4.5 text-[color:var(--color-text-secondary)]">{t('rest', { count: rest.length })}</span>
                <Figures sum={restSum} most={most} />
              </button>
            ) : null}
          </>
        ) : (
          <ul className="grid gap-2.5">
            {parts.map((part) => {
              const fileName = namesOf(part.files);
              return (
                <li key={part.key} data-testid="work-part" data-part={part.key}>
                  <p title={placeName(part.of)} className="truncate px-4 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{placeName(part.of)}</p>
                  <ul>{part.files.map((file) => <FileRow key={file.path} file={file} name={fileName(file)} isNow={isJustNow(file)} most={most} />)}</ul>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
