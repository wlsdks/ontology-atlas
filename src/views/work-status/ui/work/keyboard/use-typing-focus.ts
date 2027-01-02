import { useEffect, useRef, type FocusEvent, type RefObject } from 'react';

import { nextToRead } from '../../../model/work/open-file';
import { NEW_TASK } from '../../../model/work/start-boxes';
import { shownPlainOf, stageTerminalOf } from '../../../model/work/task-terminals';
import { projectDesk, workDesk } from '../desk';
import type { useOpenFile } from '../file/use-open-file';
import { folderRowKey } from '../list/ProjectHead';
import type { Middle } from '../middle/use-middle';
import type { WhatIsOpen } from '../open/use-what-is-open';
import type { ProjectInFront } from '../terminals/use-project-in-front';
import { ofTask, webTabs } from '../web-desk';

export interface TypingFocusParts {
  open: WhatIsOpen;
  front: ProjectInFront;
  middle: Middle;
  file: ReturnType<typeof useOpenFile>;
  /** Files of the other side, which hear as well where the keyboard goes. */
  others: readonly ReturnType<typeof useOpenFile>[];
  /** The task's changed files in the panel's order. */
  paths: readonly string[];
  listRef: RefObject<HTMLElement | null>;
  /** The open task's name, which has the keyboard while the list is folded. */
  nameRef: RefObject<HTMLElement | null>;
}

/** Who has the keyboard: what a person typed in has it again on return, and a tab or a terminal hands it on. */
export function useTypingFocus({ open: { place, isShown, task, chosen }, front: { project, isLarge, isStartShown }, middle: { web, webTab, inSight, record }, file, others, paths, listRef, nameRef }: TypingFocusParts) {
  // Whoever typed in a terminal, went to another screen or to this computer and came back types on in it.
  const hasArrived = useRef(false);
  useEffect(() => {
    if (place) hasArrived.current = false;
    if (!isShown || place || hasArrived.current) return;
    hasArrived.current = true;
    if (webTab) return;
    if (isLarge) projectDesk.focus(project);
    else if (inSight && inSight === workDesk.focused()) workDesk.terminal(inSight).focus();
  });
  /** Whether a file is open to take it. */
  const focusFile = () => {
    const text = file.view?.textRef.current ?? null;
    text?.focus({ preventScroll: true });
    return text !== null;
  };
  /** The task's row, or its name while the list is folded. */
  const focusRow = () => {
    const row = isLarge ? folderRowKey(project) : isStartShown ? NEW_TASK : (chosen ?? '');
    (listRef.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(row)}"]`) ?? nameRef.current)?.focus();
  };
  const focusChanges = () => {
    if (isLarge || isStartShown) return false;
    if (file.openPath !== null) return focusFile();
    const path = nextToRead(paths, file.lastPath);
    if (path !== null) file.press(path, document.activeElement instanceof HTMLElement ? document.activeElement : null);
    return path !== null;
  };
  return {
    onFocus({ target }: FocusEvent<HTMLElement>) {
      // The page's own focus on arrival stands on a heading, which nobody types in.
      if (target.tabIndex < 0) return;
      workDesk.keepFocus(target.closest('[data-open-file], [data-work-ask], [data-work-talk]') ? null : (target.closest<HTMLElement>('[data-terminal]')?.dataset.terminal ?? null));
      for (const one of [file, ...others]) one.onFocusMoved(target);
    },
    onBlur({ relatedTarget }: FocusEvent<HTMLElement>) {
      if (relatedTarget === null && document.hasFocus()) for (const one of [file, ...others]) one.onFocusLost();
    },
    focusFile,
    focusRow,
    /** What the task changed, or its row where that is nothing. */
    focusResult() {
      if (!focusChanges()) focusRow();
    },
    focusTab() {
      // Of two terminals of one task the browser tabs may stand at the other side.
      if (task && web.tabs.length > 0 && webTabs.of(ofTask(task.id)).shown !== null) return web.focus();
      const now = task && (shownPlainOf(task, workDesk.read().shown) ?? stageTerminalOf(task));
      // A record stands over its agent's terminal: the keys scroll what is read, and go to the terminal once it closes.
      const read = now && now.id === record.terminal ? document.querySelector<HTMLElement>('[data-subagent-record] [role="log"]') : null;
      if (read) read.focus({ preventScroll: true });
      else if (now) workDesk.terminal(now.id).focus();
    },
  };
}

export type TypingFocus = ReturnType<typeof useTypingFocus>;
