import { useEffect, useRef, type FocusEvent, type RefObject } from 'react';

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
  listRef: RefObject<HTMLElement | null>;
  /** The open task's name, which has the keyboard while the list is folded. */
  nameRef: RefObject<HTMLElement | null>;
}

/** Who has the keyboard: what a person typed in has it again on return, and a tab or a terminal hands it on. */
export function useTypingFocus({ open: { place, isShown, task, chosen }, front: { project, isLarge, isStartShown }, middle: { web, webTab, inSight, record }, file, listRef, nameRef }: TypingFocusParts) {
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
  return {
    onFocus({ target }: FocusEvent<HTMLElement>) {
      // The page's own focus on arrival stands on a heading, which nobody types in.
      if (target.tabIndex < 0) return;
      workDesk.keepFocus(target.closest('[data-open-file], [data-work-ask], [data-work-talk]') ? null : (target.closest<HTMLElement>('[data-terminal]')?.dataset.terminal ?? null));
      file.onFocusMoved(target);
    },
    onBlur({ relatedTarget }: FocusEvent<HTMLElement>) {
      if (relatedTarget === null && document.hasFocus()) file.onFocusLost();
    },
    /** Whether a file is open to take it. */
    focusFile() {
      const text = file.view?.textRef.current ?? null;
      text?.focus({ preventScroll: true });
      return text !== null;
    },
    /** The key that leaves a terminal goes to the task's row, or to its name while the list is folded. */
    leaveTerminal() {
      const row = isLarge ? folderRowKey(project) : isStartShown ? NEW_TASK : (chosen ?? '');
      (listRef.current?.querySelector<HTMLElement>(`[data-row-button="${CSS.escape(row)}"]`) ?? nameRef.current)?.focus();
    },
    focusTab() {
      if (task && webTabs.of(ofTask(task.id)).shown !== null) return web.focus();
      const now = task && (shownPlainOf(task, workDesk.read().shown) ?? stageTerminalOf(task));
      // A record stands over its agent's terminal: the keys scroll what is read, and go to the terminal once it closes.
      const read = now && now.id === record.terminal ? document.querySelector<HTMLElement>('[data-subagent-record] [role="log"]') : null;
      if (read) read.focus({ preventScroll: true });
      else if (now) workDesk.terminal(now.id).focus();
    },
  };
}

export type TypingFocus = ReturnType<typeof useTypingFocus>;
