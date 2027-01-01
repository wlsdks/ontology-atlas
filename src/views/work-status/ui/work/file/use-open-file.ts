import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from 'react';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import { plainFileName } from '@/shared/lib/code-line-pieces';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import type { OpenTerminal } from '@/features/terminal';
import { type LineRange, rowsKept, type TopLine } from '@/widgets/work-monitor';

import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { sinceRead } from '../../../model/work/file-answer';
import { asks, fileAfter, fileKeyAct, keyboardAfterClosing, neighbourOf, rests, type FileMoment } from '../../../model/work/open-file';
import { stageTerminalOf } from '../../../model/work/task-terminals';
import { type LineNote, remove } from '../../../model/work/line-notes';
import type { WorkDesk } from '../../../model/work/work-desk';
import { holdsTerminal } from '../TaskStage';
import { keptFiles } from './kept-files';
import { taskNotes } from './task-notes';
import { useFileRead } from './use-file-read';

export interface OpenFileParts {
  task: StartedTask | null;
  /** Its agent as Monitor's newest look tells it; `null` for one no look has told of. */
  agent: RunningAgent | null;
  desk: WorkDesk<OpenTerminal>;
  /** When Enter last went to the agent's terminal. */
  enterAtMs: number | undefined;
  list: TaskChangesRead | null;
  /** The task's files in the panel's order. */
  paths: readonly string[];
  /** Holds each file's row. */
  panelRef: RefObject<HTMLElement | null>;
  /** Has the keyboard after the file where the row is not there. */
  nameRef: RefObject<HTMLElement | null>;
  /** The agent's conversation stands in place of its terminal. */
  isInTalk: boolean;
}

const NO_FOLDS: readonly LineRange[] = [];

/** The file a person reads over the agent's terminal: which, whether it may stand there, and who has the keyboard. */
export function useOpenFile({ task, agent, desk, enterAtMs, list, paths, panelRef, nameRef, isInTalk }: OpenFileParts) {
  const kept = useSyncExternalStore(keptFiles.subscribe, keptFiles.read, keptFiles.read);
  const id = task?.id ?? '';
  const terminalId = task && holdsTerminal(task) ? stageTerminalOf(task)!.id : null;
  /** `file`, a terminal's id, or neither; and whether what is typed in that terminal shows. */
  const [at, setAt] = useState<{ place: string | null; isTypingInSight: boolean }>(() => ({ place: desk.focused(), isTypingInSight: true }));
  const [closed, setClosed] = useState<string | null>(null);
  /** The note whose press in the panel opened its file, to be brought into sight there. */
  const [wantedNote, setWantedNote] = useState<string | null>(null);
  const textRef = useRef<HTMLDivElement>(null);
  /** Of the terminal, once it has the keyboard. */
  const covered = useRef(0);
  const wantsKeyboard = useRef(false);
  /** Where a key opened the file from, to go back to; never a terminal, where a second Escape would stop an agent at work. */
  const openedFrom = useRef<HTMLElement | null>(null);
  const holdsKey = useRef(false);
  const topWanted = useRef<TopLine | null>(null);
  const lastAt = useRef(0);

  const file = kept.get(id) ?? null;
  /** One rest of the agent in one terminal, by the answer it followed. */
  const rest = `${terminalId} ${agent?.line.kind === 'finished' ? agent.line.endedAtMs : null}`;
  /** The rest that ended by itself, seen in the terminal before Atlas reads of it. */
  const [ended, setEnded] = useState<string | null>(null);
  const doesRest = rests(agent, enterAtMs) && ended !== rest;
  const keyboard = at.place === 'file' ? 'file' : at.place !== null && at.place === terminalId ? 'terminal' : 'elsewhere';
  // Worked out while drawing, so no frame shows a file that may not stand.
  const next = fileAfter(file, { is: 'look', keyboard, doesRest, isTypingInSight: at.isTypingInSight });
  const open = next?.isOpen ? file : null;
  const path = open?.path ?? null;
  useLayoutEffect(() => {
    if (next !== null && next !== file) keptFiles.keep(id, next);
  }, [id, file, next]);
  const closedNow = next !== null && next !== file ? plainFileName(next.path.split('/').at(-1)!) : closed;
  if (closedNow !== closed) setClosed(closedNow);

  const { shown, readAgain } = useFileRead(task, path, list);
  const place = path === null ? -1 : paths.indexOf(path);
  useEffect(() => {
    if (place >= 0) lastAt.current = place;
  }, [place]);
  useLayoutEffect(() => {
    if (!wantsKeyboard.current || !textRef.current) return;
    wantsKeyboard.current = false;
    textRef.current.focus({ preventScroll: true });
  });

  useEffect(() => {
    if (terminalId === null) return undefined;
    return desk.terminal(terminalId).onEnter(() => {
      const held = keptFiles.read().get(id) ?? null;
      const after = fileAfter(held, { is: 'enter' });
      if (after && after !== held) keptFiles.keep(id, after);
    });
  }, [desk, id, terminalId]);

  const mayWakeUnderIt = path !== null && doesRest && keyboard === 'terminal';
  useEffect(() => {
    if (!mayWakeUnderIt || terminalId === null) return undefined;
    return desk.terminal(terminalId).onMovedAlone(() => covered.current, () => setEnded(rest));
  }, [desk, mayWakeUnderIt, terminalId, rest]);

  const apply = (moment: FileMoment) => {
    const after = fileAfter(file, moment);
    if (after && after !== file) keptFiles.keep(id, after, moment.is === 'press' ? { openedAtMs: Date.now() } : {});
  };
  const show = (wanted: string) => {
    if (!task) return;
    wantsKeyboard.current = true;
    topWanted.current = null;
    setWantedNote(null);
    setClosed(null);
    setAt({ place: 'file', isTypingInSight: true });
    apply({ is: 'press', path: wanted });
  };
  const press = (wanted: string, from: HTMLElement | null = null) => {
    openedFrom.current = from?.closest('.xterm') ? null : from;
    show(wanted);
  };
  const close = () => {
    const to = keyboardAfterClosing(doesRest);
    const row = path === null ? null : panelRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"] button`);
    apply({ is: 'close' });
    if (to === 'terminal' && terminalId !== null && !isInTalk) desk.terminal(terminalId).focus();
    else ((openedFrom.current?.isConnected ? openedFrom.current : row) ?? nameRef.current)?.focus();
  };
  const step = (to: 'before' | 'after') => {
    const wanted = path === null || isFolderGone ? null : neighbourOf(paths, path, lastAt.current, to);
    if (wanted !== null) show(wanted);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const act = fileKeyAct(event);
    if (act !== 'close' && act !== 'before' && act !== 'after') {
      if (event.key === 'Escape') event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (act !== 'close') return step(act);
    holdsKey.current = true;
    close();
  };

  const latestOpen = useLatestRef({ id, isOpen: open !== null, close });
  /** The notes of `sentOf` went to its agent, so what stood over it gives way; words begun since then hold the file. */
  const notesSent = (sentOf: string) => {
    const now = latestOpen.current;
    if (now.id === sentOf && now.isOpen && taskNotes.of(sentOf).writing === null) now.close();
  };

  /** A key still down from closing the file is not for whatever has the keyboard now. */
  const stopHeldKey = (event: KeyboardEvent) => {
    if (!event.repeat) holdsKey.current = false;
    if (!holdsKey.current) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const hidesCursor = () => {
    const grid = terminalId === null ? null : desk.terminal(terminalId).grid();
    return grid !== null && grid.cursorRow < covered.current;
  };
  const onFocusMoved = (target: Element) => {
    if (target.closest('[data-open-file]')) return setAt({ place: 'file', isTypingInSight: true });
    // An answer is written over the terminal, and none of it is typed there; nor is anything in the conversation.
    const terminal = target.closest('[data-work-ask], [data-work-talk]') ? null : (target.closest<HTMLElement>('[data-terminal]')?.dataset.terminal ?? null);
    // The find bar takes letters too, and stands where the file does.
    setAt({ place: terminal, isTypingInSight: terminal !== terminalId || (target.closest('.xterm') !== null && !hidesCursor()) });
  };
  const onFocusLost = () => setAt({ place: null, isTypingInSight: true });
  const latestLook = useLatestRef({ keyboard, hidesCursor });
  const onCover = useCallback((rows: number) => {
    covered.current = rows;
    const { keyboard: now, hidesCursor: hides } = latestLook.current;
    if (now === 'terminal' && hides()) setAt((before) => ({ ...before, isTypingInSight: false }));
  }, [latestLook]);

  const text = shown?.answer.is === 'text' ? shown.answer.file : null;
  const found = shown && text ? (shown.found ?? sinceRead(text, shown.path, shown.list, list)) : null;
  const isFolderGone = found === 'folderGone' || shown?.answer.is === 'folderGone';
  const isOwnText = shown?.path === path;

  return {
    /** For the panel: the row that is open, and the one last read. */
    openPath: path,
    lastPath: open ? null : (file?.path ?? null),
    openedAtMs: file?.openedAtMs ?? null,
    press,
    pressNote: ({ id: note, path: of }: Pick<LineNote, 'id' | 'path'>) => {
      press(of);
      setWantedNote(note);
    },
    removeNote: (note: string) => taskNotes.change(id, (before) => remove(before, note)),
    close,
    notesSent,
    /** The task's row was pressed, which gives its terminal the keyboard a moment later. */
    chose: (terminal: string | null) => {
      setClosed(null);
      setAt({ place: terminal, isTypingInSight: true });
    },
    onFocusMoved,
    /** The keyboard went to nothing on the page, while the window has it. */
    onFocusLost,
    stopHeldKey,
    /** The file that the turn to the terminal closed, for a screen reader. */
    closed,
    view: shown && {
      shown,
      found,
      textRef,
      hasKeyboard: keyboard === 'file',
      hasOthers: paths.length > 1 && !isFolderGone,
      listed: list?.kind === 'read' ? (list.files.find((each) => each.path === shown.path) ?? null) : null,
      terminal: terminalId === null ? null : desk.terminal(terminalId),
      wantedNote,
      onNoteShown: () => setWantedNote(null),
      /** Sends the notes of the task, where there are any and its agent can take them. */
      onSendNotes: null as (() => void) | null,
      mayTakeAll: doesRest && !asks(agent) && keyboard !== 'terminal',
      keep: rowsKept(asks(agent) || keyboard === 'terminal'),
      opened: (isOwnText && open?.opened) || NO_FOLDS,
      topOf: (): TopLine | null => {
        const wanted = topWanted.current;
        topWanted.current = null;
        const held = keptFiles.topOf(id);
        return wanted ?? (held && { ...held, text: null });
      },
      onTop: (line: TopLine) => {
        if (isOwnText) keptFiles.keepTop(line, id);
      },
      onCover,
      onKeyDown,
      onClose: (byKey: boolean) => {
        holdsKey.current = byKey;
        close();
      },
      onAnswer: asks(agent) && keyboard === 'file' && terminalId !== null ? (byKey: boolean) => {
        holdsKey.current = byKey;
        desk.terminal(terminalId).focus();
      } : null,
      onOpenFold: ({ from, to }: LineRange) => {
        if (open) keptFiles.keep(id, open, { opened: [...open.opened, { from, to }] });
        textRef.current?.focus({ preventScroll: true });
      },
      onReadAgain: (top: TopLine | null) => {
        topWanted.current = top;
        if (open) keptFiles.keep(id, open, { openedAtMs: Date.now() });
        readAgain();
        textRef.current?.focus({ preventScroll: true });
      },
    },
  };
}

export type OpenFileView = NonNullable<ReturnType<typeof useOpenFile>['view']>;
