import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';

import type { Row } from '@/shared/contract/work-changes';
import { holdFor } from '@/shared/lib/scheduling/delays';
import { blocksOf, type Lit, type LineRange, linesIn, type Noted, type NotesOnLines, numberOf } from '@/widgets/work-monitor';

import { lineId, linesBetween, type NotedLine, noteOn, NO_NOTES, reachingTo, remove, reread, rewrite, settle, spanOf, standsUnder, unchangedNow, write } from '../../../model/work/line-notes';
import { fileKeyAct } from '../../../model/work/open-file';
import { KeptNote, NoteField } from './LineNote';
import { taskNotes } from './task-notes';
import type { ShownFile } from './use-file-read';

/** A press that brings the window to the front may reach the page right after, and was meant for the window alone. */
const WINDOW_PRESS_MS = 150;

interface Marked {
  /** One end of the marked lines, and the other, where the next step goes on. */
  from: string;
  to: string;
}

export interface LineNotesParts {
  shown: ShownFile;
  rows: readonly Row[] | null;
  opened: readonly LineRange[];
  textRef: RefObject<HTMLElement | null>;
  bodyRef: RefObject<HTMLElement | null>;
}

const rowAt = (target: EventTarget) => (target as Element).closest<HTMLElement>('[data-row]')?.dataset.row ?? null;
const placesOf = (lines: readonly NotedLine[]) => lines.map((line, index): [string, Noted] => [lineId(line), lines.length === 1 ? 'alone' : index === 0 ? 'first' : index === lines.length - 1 ? 'last' : 'within']);

/** What a person says on the lines of the open file, by a press or by keys; where its notes stand, and its folds with none of them inside. */
export function useLineNotes({ shown: { task, path, answer }, rows, opened, textRef, bodyRef }: LineNotesParts) {
  const held = useSyncExternalStore(taskNotes.subscribe, () => taskNotes.of(task), () => NO_NOTES);
  const lines = useMemo(() => (rows ? linesIn(rows) : []), [rows]);
  const notes = useMemo(() => held.notes.filter((note) => note.path === path), [held.notes, path]);
  const writing = held.writing?.path === path ? held.writing : null;
  const writingLines = writing?.lines ?? null;
  const [marked, setMarked] = useState<(Marked & { path: string }) | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const mark = marked?.path === path ? marked : null;
  /** Where the keys go on once nothing is marked. */
  const lastRow = useRef<string | null>(null);

  const standing = useMemo(() => notes.map((note) => ({ note, row: standsUnder(lines, note) })), [notes, lines]);
  const blocks = useMemo(() => {
    if (!rows) return null;
    const spans = [...standing.map(({ note, row }) => spanOf(note.isChanged ? lines.filter((line) => lineId(line) === row) : note.lines)), writingLines && spanOf(writingLines)];
    return blocksOf(rows, [...opened, ...spans.filter((span) => span !== null)]);
  }, [rows, opened, standing, lines, writingLines]);

  const change = (act: Parameters<typeof taskNotes.change>[1]) => taskNotes.change(task, act);
  const focusText = () => textRef.current?.focus({ preventScroll: true });
  const open = (about: readonly NotedLine[]) => {
    setMarked(null);
    lastRow.current = about.length > 0 ? lineId(about.at(-1)!) : lastRow.current;
    change((before, newId) => write(before, path, about, newId));
  };
  const keep = () => {
    focusText();
    change(settle);
  };
  const removeNote = (id: string) => {
    focusText();
    change((before) => remove(before, id));
  };

  // Read again: each note goes with its lines. The field was left by the press that asked for it.
  useLayoutEffect(() => {
    if (answer.is === 'text' && rows) taskNotes.change(task, (before) => reread(before, path, lines, { isPartial: rows.length > lines.length }));
    if (answer.is === 'noLonger') taskNotes.change(task, (before) => unchangedNow(before, path));
  }, [task, path, answer, rows, lines]);
  // Another file, a closed one, another task: the words stay as a note.
  useEffect(() => () => taskNotes.change(task, (before) => (before.writing?.path === path ? settle(before) : before)), [task, path]);

  /**
   * The row the pointer went down on, and whether that was on its number, from where a drag marks lines up to `to`. The
   * marked lines on screen may be one move behind it as the press ends.
   */
  const down = useRef<{ path: string; row: string; to: string; isOnNumber: boolean; isReach: boolean } | null>(null);
  const isPressing = useRef(false);
  const wasLeftByPress = useRef(false);
  const pointer = useRef({ x: NaN, y: NaN });
  const cameForwardAt = useRef(-Infinity);
  const endPress = useRef(() => undefined as void);
  useEffect(() => {
    endPress.current = () => {
      const from = down.current;
      isPressing.current = false;
      if (from?.isOnNumber) {
        down.current = null;
        if (from.path === path) open(linesBetween(lines, from.row, from.to));
      }
      if (!wasLeftByPress.current) return;
      wasLeftByPress.current = false;
      // After the click that this press becomes: it may have opened the next field, or asked for another act on this one.
      holdFor(() => {
        if (!bodyRef.current?.querySelector('[data-note-field]')?.contains(document.activeElement)) taskNotes.change(task, settle);
      }, 0);
    };
  });
  useEffect(() => {
    const up = () => endPress.current();
    const cameForward = (event: FocusEvent) => void (cameForwardAt.current = event.timeStamp);
    window.addEventListener('mouseup', up);
    window.addEventListener('focus', cameForward);
    return () => {
      window.removeEventListener('mouseup', up);
      window.removeEventListener('focus', cameForward);
    };
  }, []);

  const presses = {
    onMouseDown(event: MouseEvent) {
      const row = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.altKey && event.timeStamp - cameForwardAt.current > WINDOW_PRESS_MS ? rowAt(event.target) : null;
      down.current = null;
      if (row === null) return;
      const isReach = event.shiftKey && writing !== null;
      const isOnNumber = !isReach && !event.shiftKey && (event.target as Element).closest('[data-number]') !== null;
      down.current = { path, row, to: row, isOnNumber, isReach };
      if (isReach || isOnNumber) event.preventDefault();
      if (isOnNumber) setMarked({ path, from: row, to: row });
    },
    onMouseMove(event: MouseEvent) {
      // The browser tells of a move also where the text moved under a pointer that stands still.
      if (event.clientX === pointer.current.x && event.clientY === pointer.current.y) return;
      pointer.current = { x: event.clientX, y: event.clientY };
      const row = rowAt(event.target);
      if (row !== hovered) setHovered(row);
      if (row === null || !down.current?.isOnNumber || down.current.to === row) return;
      down.current.to = row;
      setMarked({ path, from: down.current.row, to: row });
    },
    onMouseLeave: () => setHovered(null),
    onClick() {
      const pressed = down.current;
      down.current = null;
      if (pressed === null) return;
      if (pressed.isReach) {
        const lines_ = lines;
        return change((before) => (before.writing ? { ...before, writing: { ...before.writing, lines: reachingTo(lines_, before.writing.lines, pressed.row) } } : before));
      }
      if (document.getSelection()?.isCollapsed === false) return;
      open(linesBetween(lines, pressed.row, pressed.row));
    },
  };

  /** The keys that go over lines and write on them; `false` for one that is not theirs. */
  const onKeyDown = (event: KeyboardEvent): boolean => {
    const act = fileKeyAct(event);
    const step = act === 'up' || act === 'reach-up' ? -1 : act === 'down' || act === 'reach-down' ? 1 : null;
    const take = () => {
      event.preventDefault();
      event.stopPropagation();
      return true;
    };
    if (step !== null) {
      const drawn = [...(bodyRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? [])];
      if (drawn.length === 0) return false;
      const from = mark?.to ?? lastRow.current;
      const at = drawn.findIndex((row) => row.dataset.row === from);
      const edge = textRef.current!.getBoundingClientRect().top;
      const next = at < 0 ? Math.max(0, drawn.findIndex((row) => row.getBoundingClientRect().bottom > edge + 1)) : Math.min(Math.max(at + step, 0), drawn.length - 1);
      const row = drawn[next]!;
      const isReach = act === 'reach-up' || act === 'reach-down';
      setMarked({ path, from: isReach && mark ? mark.from : row.dataset.row!, to: row.dataset.row! });
      setHovered(null);
      focusText();
      row.scrollIntoView({ block: 'nearest' });
      return take();
    }
    if (mark === null || (event.target as Element).closest('button')) return false;
    if (act === 'write') {
      open(linesBetween(lines, mark.from, mark.to));
      return take();
    }
    if (act !== 'remove') return false;
    const note = noteOn(notes, path, mark.to) ?? standing.find(({ row }) => row === mark.to)?.note;
    if (note) removeNote(note.id);
    return take();
  };

  /** Brings a note into sight, its line marked. */
  const goTo = (id: string) => {
    const row = standing.find(({ note }) => note.id === id)?.row ?? null;
    if (row === null) return;
    setMarked({ path, from: row, to: row });
    bodyRef.current?.querySelector(`[data-row="${CSS.escape(row)}"]`)?.scrollIntoView({ block: 'center' });
  };

  const markedLines = useMemo(() => (mark ? linesBetween(lines, mark.from, mark.to) : []), [mark, lines]);
  const lit = useMemo(() => {
    const all = new Map<string, Lit>(markedLines.map((line, index) => [lineId(line), index === markedLines.length - 1 ? 'last' : 'within']));
    if (hovered !== null && !all.has(hovered)) all.set(hovered, 'last');
    return all;
  }, [markedLines, hovered]);
  const noted = useMemo(() => new Map<string, Noted>([...standing.flatMap(({ note, row }) => (note.isChanged ? (row === null ? [] : [[row, 'alone'] as [string, Noted]]) : placesOf(note.lines))), ...placesOf(writingLines ?? [])]), [standing, writingLines]);

  const under = new Map<string, ReactNode[]>();
  const put = (row: string, node: ReactNode) => under.set(row, [...(under.get(row) ?? []), node]);
  for (const { note, row } of standing) {
    if (row !== null && note.id !== writing?.id) put(row, <KeptNote key={note.id} note={note} onEdit={() => change((before) => rewrite(before, note.id))} onRemove={() => removeNote(note.id)} />);
  }
  const field = writing && standsUnder(lines, { lines: writing.lines, isChanged: false });
  if (writing && field) {
    const leave = () => {
      if (isPressing.current) wasLeftByPress.current = true;
      // A field that gave way to the next one is left by nobody.
      else if (taskNotes.of(task).writing?.lines === writing.lines) change(settle);
    };
    put(field, <NoteField key="field" words={writing.words} onWords={(words) => change((before) => (before.writing ? { ...before, writing: { ...before.writing, words } } : before))} onKeep={keep} onLeft={leave} />);
  }
  const onLines: NotesOnLines = { lit, noted, under };
  const last = markedLines.at(-1);

  return {
    blocks,
    onLines,
    presses,
    /** On all of the file: the field is left only once the press is over, for what it goes to would move from under it. */
    onPressBegins: () => void (isPressing.current = true),
    onKeyDown,
    goTo,
    is: writing ? ('writing' as const) : mark ? ('marked' as const) : held.notes.length > 0 ? ('noted' as const) : ('none' as const),
    /** The marked line, for who cannot see it. */
    says: last && mark ? `${numberOf(last)} ${last.text}` : '',
    /** Changes with each thing under a line that can make the text longer. */
    grows: `${notes.length} ${field ?? ''} ${writing?.words ?? ''}`,
  };
}

export type FileNotesAre = ReturnType<typeof useLineNotes>['is'];
