import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowRight, ChevronDown, ChevronRight, Minus, Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react';
import { flushSync } from 'react-dom';
import { useTranslations } from 'use-intl';

import type { ChangedFile, NotCounted, PlaceOf } from '@/shared/contract/work-changes';
import { cn } from '@/shared/lib/cn';
import { plainFileName } from '@/shared/lib/code-line-pieces';
import { isApplePlatform } from '@/shared/lib/keyboard/command-key';
import { taskResultKeyWords } from '@/shared/lib/keyboard/task-result-key';
import { Button, IconButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { ADDED_CLASS, REMOVED_CLASS } from '@/widgets/work-monitor';

import { linesOf, MOST_FILES_OF_PART, overlapsOf, splitParts, sumOf, type LineSum, type Part, type ReadChanges } from '../../../model/work/changed-parts';
import { lastNameOf, shortNamesOf } from '../../../model/work/file-names';
import { nextToRead } from '../../../model/work/open-file';
import { type LineNote, numbersOf } from '../../../model/work/line-notes';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { useLineFigures } from '../Lines';
import { OverlapGlyph } from '../OverlapGlyph';
import { FOCUS_CLASS, RAISED_CLASS } from '../work-classes';
import type { PanelOrder } from './use-panel-order';

const JUST_NOW_MS = 60_000;
const OVERLAPS_SHOWN = 2;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|heic|ico|bmp|tiff?|icns)$/i;

const ROW_CLASS = 'grid w-full flex-none grid-cols-[minmax(0,1fr)_auto_2.25rem] items-center gap-x-1 rounded-chip px-2.5 text-left text-label leading-label tabular-nums';
const FILE_CLASS = 'min-w-0 truncate text-body leading-body text-[color:var(--color-text-secondary)]';
const WORD_CLASS = 'flex-none text-[color:var(--color-text-tertiary)]';
const CARD_CLASS = cn('rounded-panel p-1.5', RAISED_CLASS);
const SAID_CLASS = cn(CARD_CLASS, 'flex min-h-11 flex-none items-center px-4 text-body leading-body text-[color:var(--color-text-secondary)]');

/** The two figure columns that every row ends in, or the one where no line of the whole list went. */
function Figures({ sum }: { sum: LineSum }) {
  const { added, removed } = useLineFigures()(sum);
  return (
    <>
      <span className={cn('text-right group-data-only-added/files:col-span-2', ADDED_CLASS)}>{added}</span>
      <span className={cn('text-right group-data-only-added/files:hidden', REMOVED_CLASS)}>{removed}</span>
    </>
  );
}

const KIND_MARK: Record<ChangedFile['how']['kind'], { icon: LucideIcon; ink: string }> = {
  new: { icon: Plus, ink: ADDED_CLASS },
  deleted: { icon: Minus, ink: REMOVED_CLASS },
  renamed: { icon: ArrowRight, ink: 'text-[color:var(--color-text-tertiary)]' },
  edited: { icon: Pencil, ink: 'text-[color:var(--color-text-tertiary)]' },
};

/** Which file is open over the agent, which was last read, and the press that opens one. */
export interface FilePresses {
  openPath: string | null;
  lastPath: string | null;
  press: (path: string) => void;
  /** Opens the file of a note at its line. */
  pressNote: (note: LineNote) => void;
  removeNote: (note: string) => void;
  close: () => void;
}

const byNumber = (note: LineNote) => numbersOf(note.lines);

/** The notes on one file, under its row. */
function NoteRows({ notes, presses }: { notes: readonly LineNote[]; presses: FilePresses }) {
  const t = useTranslations('workStatus.startWork.notes');
  if (notes.length === 0) return null;
  const widest = Math.max(...notes.map((note) => byNumber(note).length));
  return (
    <ul style={{ '--note-number': `${widest}ch` } as CSSProperties} className="pb-1">
      {notes.map((note) => (
        <li key={note.id} data-testid="work-file-note" className="group/note flex items-center">
          <button type="button" title={note.words} onClick={() => presses.pressNote(note)} className={cn('grid h-7 min-w-0 flex-1 grid-cols-[var(--note-number)_minmax(0,1fr)_auto] items-center gap-x-2 rounded-chip pl-7.75 pr-2.5 text-left text-label leading-label tabular-nums transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
            <span className="whitespace-nowrap text-[color:var(--color-text-tertiary)]">{byNumber(note)}</span>
            <span className={FILE_CLASS}>{note.words.replace(/\s+/g, ' ')}</span>
            {note.isChanged ? <span className={WORD_CLASS}>{t('changedShort')}</span> : null}
          </button>
          <IconButton size="sm" label={t('remove')} hoverInk="strong" onClick={() => presses.removeNote(note.id)} className={cn('flex-none opacity-0 focus-visible:opacity-100 group-hover/note:opacity-100 group-focus-within/note:opacity-100', FOCUS_CLASS)}><Trash2 aria-hidden size={ICON_SIZE.sm} /></IconButton>
        </li>
      ))}
    </ul>
  );
}

const countOn = (notes: readonly LineNote[], files: readonly ChangedFile[]) => notes.filter((note) => files.some(({ path }) => path === note.path)).length;

/** How many notes stand on files that are folded away here. */
function NoteCount({ count }: { count: number }) {
  const t = useTranslations('workStatus.startWork.notes');
  return count > 0 ? <span data-testid="work-note-count" className={cn(WORD_CLASS, 'text-label leading-label')}>{t('count', { count })}</span> : null;
}

function FileRow({ file, name, isNow, isInPart, notes = [], presses }: { file: ChangedFile; /** All of the task. */ notes?: readonly LineNote[]; name: string; isNow: boolean; isInPart?: boolean; presses: FilePresses }) {
  const t = useTranslations('workStatus.startWork.pane');
  const words = useTranslations('workStatus.startWork.file');
  const { lines, how, path } = file;
  const Icon = KIND_MARK[how.kind].icon;
  const [isOpen, isLast] = [path === presses.openPath, path === presses.lastPath];
  const uncounted = (why: NotCounted) => (why === 'secret-name' ? { word: t('notRead'), why: t('noText') } : { word: t('notCounted'), why: t('notCountedWhy') });
  const instead = lines.kind === 'counted' ? null : lines.kind === 'binary' ? { word: t(IMAGE.test(path) ? 'image' : 'binary'), why: undefined } : uncounted(lines.why);
  const became = how.kind === 'deleted' ? t('deleted') : how.kind === 'renamed' ? words('renamed') : null;
  const [first, ...later] = [became, isLast ? words('lastRead') : null, isNow ? t('now') : null].filter((word) => word !== null);
  return (
    <li data-testid="work-file" data-path={path}>
      <button type="button" aria-pressed={isOpen} onClick={() => presses.press(path)} className={cn(ROW_CLASS, 'h-8 transition-colors', isInPart && 'pl-6', isOpen ? 'bg-[color:var(--color-overlay-3)]' : 'hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        {/* One line high: a later word that does not fit wraps out of sight, before the name is cut for it. */}
        <span className="flex h-5 min-w-0 flex-wrap content-start items-center gap-x-2 overflow-hidden" title={plainFileName(how.kind === 'renamed' ? `${how.before} → ${path}` : path)}>
          <span className="flex min-w-0 max-w-full items-center gap-2">
            <Icon size={13} aria-hidden className={cn('flex-none', KIND_MARK[how.kind].ink)} />
            {how.kind === 'new' ? <span className="sr-only">{words('new')}</span> : null}
            <span className={cn(FILE_CLASS, (isOpen || isLast) && 'text-[color:var(--color-text-primary)]')}>{plainFileName(name)}</span>
            {first ? <span data-testid="work-file-word" className={WORD_CLASS}>{first}</span> : null}
          </span>
          {later.map((word) => <span key={word} data-testid="work-file-word" className={WORD_CLASS}>{word}</span>)}
        </span>
        {instead ? <span className="col-span-2 truncate text-right text-[color:var(--color-text-tertiary)]" title={instead.why}>{instead.word}</span> : <Figures sum={linesOf(file)} />}
      </button>
      <NoteRows notes={notes.filter((note) => note.path === path)} presses={presses} />
    </li>
  );
}

/** A concept by its title, a folder by its last name, or by its whole path where two would read the same. */
export function usePlaceName(places: readonly PlaceOf[], titleOf: (note: string) => string): (of: PlaceOf) => string {
  const t = useTranslations('workStatus.startWork.pane');
  // A folder may be called a folder already.
  const word = t('folderOf', { name: '' }).trim();
  const inWords = (name: string) => (name.toLowerCase().endsWith(word) ? name : t('folderOf', { name }));
  const plain = (of: PlaceOf) => {
    if (of.kind === 'folder') return of.folder === '' ? t('top') : inWords(lastNameOf(of.folder));
    return of.kind === 'concept' ? titleOf(of.note) : inWords(titleOf(of.note));
  };
  const count = new Map<string, number>();
  for (const of of places) count.set(plain(of), (count.get(plain(of)) ?? 0) + 1);
  return (of) => plainFileName(of.kind !== 'concept' && of.folder !== '' && count.get(plain(of))! > 1 ? of.folder : plain(of));
}

function PartRow({ part, name, notes, isOpen, isWhole, isJustNow, onPress, onWhole, presses }: { part: Part; name: string; notes: readonly LineNote[]; isOpen: boolean; isWhole: boolean; isJustNow: (file: ChangedFile) => boolean; onPress: () => void; onWhole: () => void; presses: FilePresses }) {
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
      <button type="button" aria-expanded={isOpen} title={name} onClick={onPress} className={cn(ROW_CLASS, 'h-8 text-body leading-body transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        <span className="flex min-w-0 items-center gap-2">
          <Chevron size={10} strokeWidth={3} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
          <span className={cn('truncate', isOpen ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-secondary)]')}>{name}</span>
          {isOpen ? null : <NoteCount count={countOn(notes, part.files)} />}
        </span>
        <Figures sum={part} />
      </button>
      {isOpen ? (
        <ul ref={list}>
          {files.map((file) => <FileRow key={file.path} file={file} name={fileName(file.path)} isNow={isJustNow(file)} isInPart notes={notes} presses={presses} />)}
          {hidden.length > 0 ? (
            <li>
              <button type="button" data-testid="work-files-more" onClick={showWhole} className={cn(ROW_CLASS, 'h-8 pl-6 text-[color:var(--color-text-tertiary)] transition-colors hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>
                <span className="flex min-w-0 items-center gap-2"><span className="truncate">{deleted > 0 ? t('moreDeleted', { count: hidden.length, deleted }) : t('more', { count: hidden.length })}</span><NoteCount count={countOn(notes, hidden)} /></span>
                <Figures sum={sumOf(hidden.map(linesOf))} />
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
    <ul className="flex-none px-2.5 pb-2.5 text-body leading-body text-[color:var(--color-text-primary)]">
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
  /** `read`'s files in the order they stand in; `null` where there are none. */
  arranged: PanelOrder | null;
  file: FilePresses;
  /** What was written on lines of the files and not sent yet, in their order. */
  notes: readonly LineNote[];
  /** Seeing the changes comes before anything else of the task. */
  isSeeNext: boolean;
  /** Under the files, and where none are left. */
  undo: ReactNode;
  /** `undo` says that the changes were undone, which tells why no file is listed. */
  isUndone: boolean;
  /** A person cleared its worktree away, so there is nothing to read until it is back. */
  isTidied?: boolean;
}

/** The files a task changed, or why they are not known. */
export function ChangedFiles({ read, arranged, isTidied = false, undo, isUndone, notes, ...names }: ChangedFilesProps) {
  const t = useTranslations('workStatus.startWork');
  if (isTidied) return <p data-testid="work-changes-said" className={SAID_CLASS}>{t('pane.tidied')}</p>;
  if (read === null) return <p data-testid="work-changes-said" className={SAID_CLASS}>{t('pane.reading')}</p>;
  if (read.kind === 'read') {
    if (arranged !== null) return <Files read={read} arranged={arranged} undo={undo} notes={notes} {...names} />;
    return (
      <div className={cn(CARD_CLASS, 'flex-none')}>
        {isUndone ? null : <p data-testid="work-changes-said" className="flex min-h-8 items-center px-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t(read.total.extent === 'whole' ? 'pane.none' : 'pane.noneFound')}</p>}
        <LeftNotes notes={notes} presses={names.file} />
        {undo}
      </div>
    );
  }
  const said = read.kind === 'not-read' ? t(`pane.unread.${read.why}`) : read.why === 'not-granted' ? t('place.notGranted') : read.why === 'no-repository' ? t('place.repositoryNotFound') : t('pane.unread.unreadable');
  return <p data-testid="work-changes-said" className={SAID_CLASS}>{said}</p>;
}

/** Notes on files that differ no more: they wait as any other until they are sent or deleted. */
function LeftNotes({ notes, presses }: { notes: readonly LineNote[]; presses: FilePresses }) {
  const paths = [...new Set(notes.map(({ path }) => path))];
  const nameOf = shortNamesOf(paths);
  return paths.map((path) => (
    <div key={path} data-testid="work-file-left" data-path={path}>
      <p title={plainFileName(path)} className="flex h-8 items-center pl-7.75 pr-2.5"><span className={FILE_CLASS}>{plainFileName(nameOf(path))}</span></p>
      <NoteRows notes={notes.filter((note) => note.path === path)} presses={presses} />
    </div>
  ));
}

function Files({ read, arranged: { parts, order }, notes, taskName, titleOf, nowMs, file: presses, isSeeNext, undo }: Omit<ChangedFilesProps, 'read' | 'arranged' | 'isTidied' | 'isUndone'> & { read: ReadChanges; arranged: PanelOrder }) {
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
  const newest = read.files.find(({ changedAt }) => changedAt !== null) ?? null;
  // The arrows can open a file that is not in sight, so its row comes into sight with it.
  const { openPath } = presses;
  /** What the button opens: the file read last, else the first of the list. */
  const readsNext = nextToRead(parts.flatMap(({ files }) => files.map(({ path }) => path)), presses.lastPath);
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
    const sizes = new ResizeObserver(() => whole.style.setProperty('--files-need', `calc(${content.offsetHeight}px + 6rem)`));
    sizes.observe(content);
    return () => sizes.disconnect();
  }, []);
  const isJustNow = (file: ChangedFile) => file === newest && nowMs - Date.parse(file.changedAt!) < JUST_NOW_MS;
  return (
    <section data-testid="work-changes" aria-label={t('total', { count: total.files })} ref={section} data-only-added={total.removed === 0 ? '' : undefined} className={cn('group/files flex min-h-[min(var(--files-need,13.5rem),13.5rem)] shrink-1000 flex-col', CARD_CLASS)}>
      <div data-testid="work-changes-total" className={cn(ROW_CLASS, 'h-10')}>
        <span className="truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(total.extent === 'whole' ? 'total' : 'atLeast', { count: total.files })}</span>
        <Figures sum={total} />
      </div>
      <div ref={scroller} className="min-h-0 overflow-y-auto overscroll-contain">
        <div ref={list}>
          {read.landed === 'not-seen' ? null : <p data-testid="work-landed" className="px-2.5 pb-2.5 text-body leading-body text-[color:var(--color-text-secondary)]">{t(read.landed === 'whole' ? 'landed' : 'partlyLanded')}</p>}
          <OverlapLines read={read} taskName={taskName} placeName={placeName} />
          {order.isLong ? (
            <>
              {newest ? <ul data-testid="work-newest" className="pb-1.5"><FileRow file={newest} name={lastNameOf(newest.path)} isNow={isJustNow(newest)} presses={presses} /></ul> : null}
              <ul>
                {shown.map((part) => (
                  <PartRow
                    key={part.key}
                    part={part}
                    name={placeName(part.of)}
                    notes={notes}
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
                <button type="button" data-testid="work-parts-rest" onClick={() => setIsUnfolded(true)} className={cn(ROW_CLASS, 'h-8 text-body leading-body transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
                  <span className="flex min-w-0 items-center gap-2 pl-4.5 text-[color:var(--color-text-secondary)]"><span className="truncate">{t('rest', { count: rest.length })}</span><NoteCount count={countOn(notes, rest.flatMap(({ files }) => files))} /></span>
                  <Figures sum={restSum} />
                </button>
              ) : null}
            </>
          ) : (
            <ul className="grid gap-2.5">
              {parts.map((part) => {
                const fileName = shortNamesOf(part.files.map(({ path }) => path));
                return (
                  <li key={part.key} data-testid="work-part" data-part={part.key}>
                    <p title={placeName(part.of)} className={cn('truncate px-2.5 pb-1 text-label leading-label text-[color:var(--color-text-tertiary)]', parts.length === 1 && 'sr-only')}>{placeName(part.of)}</p>
                    <ul>{part.files.map((file) => <FileRow key={file.path} file={file} name={fileName(file.path)} isNow={isJustNow(file)} notes={notes} presses={presses} />)}</ul>
                  </li>
                );
              })}
            </ul>
          )}
          <LeftNotes notes={notes.filter((note) => !read.files.some(({ path }) => path === note.path))} presses={presses} />
        </div>
      </div>
      {undo}
      {/* One button in one place, so the card keeps its height as a file opens and closes. */}
      <Button size="sm" variant={isSeeNext ? 'primary' : 'fill'} data-testid="work-see-changes" aria-keyshortcuts={isApplePlatform() ? 'Meta+;' : 'Control+Shift+;'} onClick={openPath === null ? () => readsNext !== null && presses.press(readsNext) : presses.close} className={cn('mt-2 h-9 w-full flex-none rounded-card font-[var(--font-weight-emphasis)]', openPath === null && !isSeeNext && RAISED_CLASS)}>{t(openPath === null ? 'see' : 'hide')}{openPath === null ? <span aria-hidden className="ml-2 font-normal opacity-60">{taskResultKeyWords()}</span> : null}</Button>
    </section>
  );
}
