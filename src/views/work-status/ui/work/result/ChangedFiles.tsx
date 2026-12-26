import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { flushSync } from 'react-dom';
import { useTranslations } from 'use-intl';

import type { ChangedFile, NotCounted, PlaceOf } from '@/shared/contract/work-changes';
import { cn } from '@/shared/lib/cn';
import { plainFileName } from '@/shared/lib/code-line-pieces';

import { linesOf, MOST_FILES_OF_PART, overlapsOf, sizeOf, splitParts, sumOf, type LineSum, type Part, type ReadChanges } from '../../../model/work/changed-parts';
import { lastNameOf, shortNamesOf } from '../../../model/work/file-names';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { ADDED_CLASS, REMOVED_CLASS, useLineFigures } from '../Lines';
import { OverlapGlyph } from '../OverlapGlyph';
import { FOCUS_CLASS } from '../work-classes';
import type { PanelOrder } from './use-panel-order';

const JUST_NOW_MS = 60_000;
const OVERLAPS_SHOWN = 2;
const BAR_PX = 61;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|heic|ico|bmp|tiff?|icns)$/i;

const ROW_CLASS = 'grid w-full flex-none grid-cols-[minmax(0,1fr)_2.75rem_2.75rem_4.5rem] items-center gap-x-1 px-4 text-left text-label leading-label tabular-nums';
const FILE_CLASS = 'min-w-0 truncate font-terminal text-code leading-code text-[color:var(--color-text-secondary)] [font-variant-ligatures:none]';
const WORD_CLASS = 'flex-none text-[color:var(--color-text-tertiary)]';
const SAID_CLASS = 'flex min-h-10 flex-none items-center px-4 py-2.5 text-body leading-body text-[color:var(--color-text-secondary)]';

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

/** Which file is open over the agent, which was last read, and the press that opens one. */
export interface FilePresses {
  openPath: string | null;
  lastPath: string | null;
  press: (path: string) => void;
}

function FileRow({ file, name, isNow, most, isInPart, presses }: { file: ChangedFile; name: string; isNow: boolean; most: number; isInPart?: boolean; presses: FilePresses }) {
  const t = useTranslations('workStatus.startWork.pane');
  const words = useTranslations('workStatus.startWork.file');
  const { lines, how, path } = file;
  const [isOpen, isLast] = [path === presses.openPath, path === presses.lastPath];
  const uncounted = (why: NotCounted) => (why === 'secret-name' ? { word: t('notRead'), why: t('noText') } : { word: t('notCounted'), why: t('notCountedWhy') });
  const instead = lines.kind === 'counted' ? null : lines.kind === 'binary' ? { word: t(IMAGE.test(path) ? 'image' : 'binary'), why: undefined } : uncounted(lines.why);
  const became = how.kind === 'deleted' ? t('deleted') : how.kind === 'new' ? words('new') : how.kind === 'renamed' ? words('renamed') : null;
  const [first, ...later] = [became, isLast ? words('lastRead') : null, isNow ? t('now') : null].filter((word) => word !== null);
  return (
    <li data-testid="work-file" data-path={path}>
      <button type="button" aria-pressed={isOpen} onClick={() => presses.press(path)} className={cn(ROW_CLASS, 'h-6 transition-colors', isInPart && 'pl-8.5', isOpen ? 'bg-[color:var(--color-overlay-3)]' : 'hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        {/* One line high: a later word that does not fit wraps out of sight, before the name is cut for it. */}
        <span className="flex h-4.5 min-w-0 flex-wrap gap-x-2 overflow-hidden" title={plainFileName(how.kind === 'renamed' ? `${how.before} → ${path}` : path)}>
          <span className="flex min-w-0 max-w-full gap-2">
            <span className={cn(FILE_CLASS, (isOpen || isLast) && 'text-[color:var(--color-text-primary)]')}>{plainFileName(name)}</span>
            {first ? <span data-testid="work-file-word" className={WORD_CLASS}>{first}</span> : null}
          </span>
          {later.map((word) => <span key={word} data-testid="work-file-word" className={WORD_CLASS}>{word}</span>)}
        </span>
        {instead ? <span className="col-span-2 truncate text-right text-[color:var(--color-text-tertiary)]" title={instead.why}>{instead.word}</span> : <Figures sum={linesOf(file)} most={most} />}
      </button>
    </li>
  );
}

/** A concept by its title, a folder by its last name, or by its whole path where two would read the same. */
function usePlaceName(places: readonly PlaceOf[], titleOf: (note: string) => string): (of: PlaceOf) => string {
  const t = useTranslations('workStatus.startWork.pane');
  const plain = (of: PlaceOf) => {
    if (of.kind === 'folder') return of.folder === '' ? t('top') : t('folderOf', { name: lastNameOf(of.folder) });
    return of.kind === 'concept' ? titleOf(of.note) : t('folderOf', { name: titleOf(of.note) });
  };
  const count = new Map<string, number>();
  for (const of of places) count.set(plain(of), (count.get(plain(of)) ?? 0) + 1);
  return (of) => plainFileName(of.kind !== 'concept' && of.folder !== '' && count.get(plain(of))! > 1 ? of.folder : plain(of));
}

function PartRow({ part, name, most, isOpen, isWhole, isJustNow, onPress, onWhole, presses }: { part: Part; name: string; most: number; isOpen: boolean; isWhole: boolean; isJustNow: (file: ChangedFile) => boolean; onPress: () => void; onWhole: () => void; presses: FilePresses }) {
  const t = useTranslations('workStatus.startWork.pane');
  const shownCount = isWhole ? part.files.length : MOST_FILES_OF_PART;
  const files = isOpen ? part.files.slice(0, shownCount) : [];
  const hidden = isOpen ? part.files.slice(shownCount) : [];
  const deleted = hidden.filter(({ how }) => how.kind === 'deleted').length;
  const fileName = shortNamesOf(part.files.map(({ path }) => path));
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  const list = useRef<HTMLUListElement>(null);
  const showWhole = () => {
    flushSync(onWhole);
    // The row that was pressed is gone, and the first file it held stands in its place.
    list.current?.children[MOST_FILES_OF_PART]?.querySelector('button')?.focus({ preventScroll: true });
  };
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
        <ul ref={list}>
          {files.map((file) => <FileRow key={file.path} file={file} name={fileName(file.path)} isNow={isJustNow(file)} most={most} isInPart presses={presses} />)}
          {hidden.length > 0 ? (
            <li>
              <button type="button" data-testid="work-files-more" onClick={showWhole} className={cn(ROW_CLASS, 'h-6 pl-8.5 text-[color:var(--color-text-tertiary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>
                <span className="truncate">{deleted > 0 ? t('moreDeleted', { count: hidden.length, deleted }) : t('more', { count: hidden.length })}</span>
                <Figures sum={sumOf(hidden.map(linesOf))} most={most} />
              </button>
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
    return t.rich('file', { path: plainFileName(lastNameOf(path)), file: (inner: ReactNode) => <span className="font-terminal text-code">{inner}</span> });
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
  /** With a terminal below, the files give way to what came of the task sooner. */
  isOverTerminal: boolean;
  /** `read`'s files in the order they stand in; `null` where there are none. */
  arranged: PanelOrder | null;
  file: FilePresses;
}

/** The files a task changed, or why they are not known. */
export function ChangedFiles({ read, arranged, ...names }: ChangedFilesProps) {
  const t = useTranslations('workStatus.startWork');
  if (read === null) return <p data-testid="work-changes-said" className={SAID_CLASS}>{t('pane.reading')}</p>;
  if (read.kind === 'read') return arranged === null ? <p data-testid="work-changes-said" className={SAID_CLASS}>{t(read.total.extent === 'whole' ? 'pane.none' : 'pane.noneFound')}</p> : <Files read={read} arranged={arranged} {...names} />;
  const said = read.kind === 'not-read' ? t(`pane.unread.${read.why}`) : read.why === 'not-granted' ? t('place.notGranted') : read.why === 'no-repository' ? t('place.repositoryNotFound') : t('pane.unread.unreadable');
  return <p data-testid="work-changes-said" className={SAID_CLASS}>{said}</p>;
}

function Files({ read, arranged: { parts, order }, taskName, titleOf, nowMs, isOverTerminal, file: presses }: Omit<ChangedFilesProps, 'read' | 'arranged'> & { read: ReadChanges; arranged: PanelOrder }) {
  const t = useTranslations('workStatus.startWork.pane');
  // The largest part is open until the person presses one; a press on the open one closes it.
  const [pressed, setPressed] = useState<{ key: string | null } | null>(null);
  const [isUnfolded, setIsUnfolded] = useState(false);
  /** The part whose every file stands. */
  const [whole, setWhole] = useState<string | null>(null);
  const chosen = pressed ? pressed.key : (parts[0]?.key ?? null);
  const placeName = usePlaceName(parts.map(({ of }) => of), titleOf);
  const { total } = read;

  const split = splitParts(parts, chosen);
  const shown = isUnfolded ? parts : split.shown;
  const rest = isUnfolded ? [] : split.rest;
  const restSum = sumOf(rest);
  const most = Math.max(1, ...(order.isLong ? [...parts, restSum] : read.files.map(linesOf)).map(sizeOf));
  const newest = read.files.find(({ changedAt }) => changedAt !== null) ?? null;
  // The arrows can open a file that is not in sight, so its row comes into sight with it.
  const { openPath } = presses;
  const [seenPath, setSeenPath] = useState<string | null>(null);
  if (openPath !== seenPath) {
    setSeenPath(openPath);
    const part = openPath === null || openPath === newest?.path ? undefined : parts.find(({ files }) => files.some(({ path }) => path === openPath));
    if (part && order.isLong) {
      if (part.key !== chosen) setPressed({ key: part.key });
      if (part.files.findIndex(({ path }) => path === openPath) >= MOST_FILES_OF_PART) setWhole(part.key);
    }
  }
  const scroller = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (openPath !== null) scroller.current?.querySelector(`[data-path="${CSS.escape(openPath)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [openPath]);
  const section = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  // What came of the task leaves the files the height they need, up to a limit: the total's row, the list and its foot.
  useLayoutEffect(() => {
    const [whole, content] = [section.current, list.current];
    if (!whole || !content) return undefined;
    const sizes = new ResizeObserver(() => whole.style.setProperty('--files-need', `calc(${content.offsetHeight}px + 3.125rem)`));
    sizes.observe(content);
    return () => sizes.disconnect();
  }, []);
  const isJustNow = (file: ChangedFile) => file === newest && nowMs - Date.parse(file.changedAt!) < JUST_NOW_MS;
  return (
    <section data-testid="work-changes" aria-label={t('total', { count: total.files })} ref={section} className={cn('flex shrink-1000 flex-col', isOverTerminal ? 'min-h-[min(var(--files-need,8.5rem),8.5rem)]' : 'min-h-[min(var(--files-need,13.5rem),13.5rem)]')}>
      <div data-testid="work-changes-total" className={cn(ROW_CLASS, 'h-10')}>
        <span className="truncate text-body leading-body text-[color:var(--color-text-secondary)]">{t(total.extent === 'whole' ? 'total' : 'atLeast', { count: total.files })}</span>
        <Figures sum={total} most={null} />
      </div>
      <div ref={scroller} className="min-h-0 overflow-y-auto overscroll-contain pb-2.5">
        <div ref={list}>
          {read.landed === 'not-seen' ? null : <p data-testid="work-landed" className="px-4 pb-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t(read.landed === 'whole' ? 'landed' : 'partlyLanded')}</p>}
          <OverlapLines read={read} taskName={taskName} placeName={placeName} />
          {order.isLong ? (
            <>
              {newest ? <ul data-testid="work-newest" className="pb-1.5"><FileRow file={newest} name={lastNameOf(newest.path)} isNow={isJustNow(newest)} most={most} presses={presses} /></ul> : null}
              <ul>
                {shown.map((part) => (
                  <PartRow
                    key={part.key}
                    part={part}
                    name={placeName(part.of)}
                    most={most}
                    isOpen={part.key === chosen}
                    isWhole={part.key === whole}
                    isJustNow={isJustNow}
                    presses={presses}
                    onWhole={() => setWhole(part.key)}
                    onPress={() => {
                      setPressed({ key: part.key === chosen ? null : part.key });
                      setIsUnfolded(false);
                      setWhole(null);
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
                const fileName = shortNamesOf(part.files.map(({ path }) => path));
                return (
                  <li key={part.key} data-testid="work-part" data-part={part.key}>
                    <p title={placeName(part.of)} className="truncate px-4 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{placeName(part.of)}</p>
                    <ul>{part.files.map((file) => <FileRow key={file.path} file={file} name={fileName(file.path)} isNow={isJustNow(file)} most={most} presses={presses} />)}</ul>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
