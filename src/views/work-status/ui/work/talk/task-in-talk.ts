import { createContext } from 'react';

import type { TaskEnd } from '@/shared/contract/task-asks';

import type { ChecksOfTask } from '../../../model/talk/work-of-turn';
import type { NamedFiles } from '../came/SaidText';

/** What the screen knows of the task in the middle beside what was said in it. */
export interface TaskInTalk {
  /** `null` where nobody can hold them against the files. */
  checks: ChecksOfTask | null;
  /** How its agent came to rest last, where that is told. */
  end: TaskEnd | null;
  /** An agent runs in the task again. */
  isBack: boolean;
  /** Its agent is at a turn now. */
  isWorking: boolean;
  nowMs: number;
  files: Omit<NamedFiles, 'nameOf'>;
  titleOf: (concept: string) => string;
}

export const TaskInTalkContext = createContext<TaskInTalk>({ checks: null, end: null, isBack: false, isWorking: false, nowMs: 0, files: { listed: [], openPath: null, press: () => {} }, titleOf: (concept) => concept });
