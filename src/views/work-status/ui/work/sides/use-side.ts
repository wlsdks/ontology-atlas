import type { RefObject } from 'react';

import type { Monitor } from '@/widgets/work-monitor';
import { runsElsewhere, waitsForPerson } from '@/widgets/work-monitor';
import type { AgentStanding } from '@/shared/contract/task-asks';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';

import type { RowStanding } from '../../../model/talk/row-standing';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import type { LineNote } from '../../../model/work/line-notes';
import type { DeskState } from '../../../model/work/work-desk';
import { workDesk } from '../desk';
import { useOpenFile } from '../file/use-open-file';
import { useNotesSend } from '../left/use-notes-send';
import { useHeardBeginnings } from '../list/use-row-standings';
import { useMiddle } from '../middle/use-middle';
import type { WhatIsOpen } from '../open/use-what-is-open';
import { usePanelOrder } from '../result/use-panel-order';
import type { ProjectInFront } from '../terminals/use-project-in-front';

/** What stands on one side of the middle. */
export interface SidePlace {
  open: Pick<WhatIsOpen, 'elsewhere' | 'row' | 'task' | 'isNothingChosen'>;
  /** The chosen tab of its task, by task. */
  shown: DeskState['shown'];
  /** The browser tabs of the task stand here; of two terminals of one task one side has them. */
  holdsWeb: boolean;
  /** The files of the task open here. */
  holdsFiles: boolean;
}

export const NO_SIDE: SidePlace = { open: { elsewhere: null, row: null, task: null, isNothingChosen: false }, shown: {}, holdsWeb: false, holdsFiles: false };

/** What one side draws of its task's agent, and what the task changed. */
export function useSide({ monitor, state, front, place: { open, shown, holdsWeb }, changesOf }: { monitor: Monitor; state: DeskState; front: ProjectInFront; place: SidePlace; changesOf: (task: StartedTask) => TaskChangesRead | null }) {
  const { row, task } = open;
  // Of an agent whose list was not read just now nothing is known, so it is not known to rest.
  const agent = row && !monitor.reading && monitor.sessionList === 'read' ? (row.session?.agent ?? null) : null;
  const middle = useMiddle({ monitor, state, open, shown, holdsWeb, front, agent });
  useHeardBeginnings(middle.heardHere);
  const changes = task && changesOf(task);
  const arranged = usePanelOrder(task?.id ?? null, changes);
  const paths = (arranged?.parts ?? []).flatMap(({ files }) => files.map(({ path }) => path));
  return { row, task, agent, middle, changes, arranged, paths };
}

export type SideShown = ReturnType<typeof useSide>;

/** The file that is open over one side's agent, and the notes written in it. */
export function useSideFile({ side: { row, task, agent, middle, changes, paths }, state, holdsFiles, standsHere, standing, panelRef, nameRef, nowMs }: { side: SideShown; state: DeskState; holdsFiles: boolean; standsHere: RowStanding | null; standing: AgentStanding | undefined; panelRef: RefObject<HTMLElement | null>; nameRef: RefObject<HTMLElement | null>; nowMs: number }) {
  const { agentId, isCovered, isInTalk, record } = middle;
  const ofFiles = holdsFiles ? task : null;
  const openFile = useOpenFile({ task: ofFiles, agent, desk: workDesk, enterAtMs: state.enterAtMs[agentId ?? ''], list: changes, paths, panelRef, nameRef, isInTalk });
  const isAtWork = standsHere ? standsHere.is === 'works' || standsHere.is === 'waits' : agent?.state === 'working' || waitsForPerson(row?.session ?? null);
  const isAsked = standing?.stands === 'asks';
  const isElsewhere = task !== null && runsElsewhere(task, row?.session ?? null);
  const notes = useNotesSend({ task, paths, isAtWork, isAsked, isElsewhere, onContinue: async (words) => (task ? workDesk.continueTask(task.id, words) : null), onSent: openFile.notesSent, nowMs });
  // A file stands over the agent's terminal: another tab hides it, and its press brings that one forward.
  const inSight = isCovered ? { openPath: null, lastPath: openFile.openPath ?? openFile.lastPath } : {};
  const bringForward = () => {
    if (task) workDesk.showTerminal(task.id, null);
    record.close();
  };
  const file = {
    ...openFile,
    ...inSight,
    press: (path: string, from: HTMLElement | null = null) => {
      bringForward();
      openFile.press(path, from);
    },
    pressNote: (note: Pick<LineNote, 'id' | 'path'>) => {
      bringForward();
      openFile.pressNote(note);
    },
    view: openFile.view && { ...openFile.view, onSendNotes: notes.send },
  };
  return { file, notes, isAtWork, isAsked, isElsewhere };
}
