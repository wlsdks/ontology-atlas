import { useState } from 'react';

import type { RunningAgent } from '@/shared/lib/work-status/signals/running-board';
import { agentTerminalOf, type Monitor } from '@/widgets/work-monitor';

import type { TalkPlace } from '../../../model/talk/talk-place';
import type { SubagentsNow } from '../../../model/work/subagents';
import { shownPlainOf, stageTerminalOf } from '../../../model/work/task-terminals';
import type { DeskState } from '../../../model/work/work-desk';
import type { WhatIsOpen } from '../open/use-what-is-open';
import { useAgentTalk, useRowStanding } from '../talk/use-agent-talk';
import type { ProjectInFront } from '../terminals/use-project-in-front';
import { useWebTabs } from '../terminals/use-web-tabs';
import { ofProject, ofTask } from '../web-desk';

export interface MiddleParts {
  monitor: Monitor;
  state: DeskState;
  open: Pick<WhatIsOpen, 'row' | 'task' | 'isNothingChosen'>;
  /** The chosen tab of the task, by task. */
  shown: DeskState['shown'];
  /** Whether the browser tabs of the task stand here. */
  holdsWeb: boolean;
  front: ProjectInFront;
  /** The open task's agent; `null` where it was not read just now. */
  agent: RunningAgent | null;
}

/** Which of what the open task or project has stands in the middle: a browser tab, a plain terminal, the agent's terminal, its conversation, or the record of a subagent. */
export function useMiddle({ monitor, state, open: { row, task, isNothingChosen }, shown, holdsWeb, front, agent }: MiddleParts) {
  const web = useWebTabs(task ? (holdsWeb ? ofTask(task.id) : null) : isNothingChosen ? ofProject(front.project) : null);
  /** It stands over the terminals of the task, or of the project's folder once that fills the page. */
  const webTab = task || front.isLarge ? web.shown : null;
  const plain = task && shownPlainOf(task, shown);
  const agentTerminal = task && agentTerminalOf(task);
  const agentId = agentTerminal?.id ?? null;
  const agentTalk = useAgentTalk({ task: task?.id ?? null, terminal: agentId, isRunning: agentTerminal?.isRunning === true, isListed: row?.session?.agent.isListed === true, isContinued: agentId !== null && state.continued.has(agentId) });
  const heardStanding = useRowStanding(agentTalk);
  const [recordOpen, setRecordOpen] = useState<{ terminal: string; subagent: string } | null>(null);
  const isCovered = plain !== null || webTab !== null;
  const subagentsNow: SubagentsNow = { running: agent?.allSubagents ?? null, readAtMs: monitor.sessionsReadAtMs };
  return {
    web,
    webTab,
    /** The plain terminal of the task that is shown. */
    plain,
    /** The terminal of the task's agent. */
    agentId,
    /** The task's terminal that a person sees. */
    inSight: (task && !webTab && (plain ?? stageTerminalOf(task))?.id) || null,
    agentTalk,
    /** What the open conversation says of its row. */
    heardStanding,
    /** The agent whose conversation is heard as it goes on. */
    heardHere: agentTalk.offer === 'both' && agentTalk.resumes === null ? agentId : null,
    isInTalk: agentTalk.place === 'talk',
    /** A plain terminal or a browser tab stands over the agent. */
    isCovered,
    canChoosePlace: !isCovered && (agentTalk.offer === 'both' || agentTalk.offer === 'waits'),
    turnTo(to: TalkPlace) {
      setRecordOpen(null);
      agentTalk.choose(to);
    },
    subagentsNow,
    goesOn: agent?.goesOn === true,
    record: {
      /** The terminal whose agent sent the subagent, also while something covers the record. */
      terminal: recordOpen?.terminal ?? null,
      /** The subagent whose record stands in the middle. */
      subagent: recordOpen && !isCovered && recordOpen.terminal === agentId ? recordOpen.subagent : null,
      show: (terminal: string, subagent: string) => setRecordOpen({ terminal, subagent }),
      close: () => setRecordOpen(null),
    },
  };
}

export type Middle = ReturnType<typeof useMiddle>;
