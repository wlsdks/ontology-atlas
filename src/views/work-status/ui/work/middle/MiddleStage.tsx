import type { ReactNode } from 'react';

import { runsElsewhere, type Monitor } from '@/widgets/work-monitor';

import type { DeskState } from '../../../model/work/work-desk';
import { workDesk } from '../desk';
import { ElsewhereStage } from '../elsewhere/ElsewhereStage';
import { OpenFile } from '../file/OpenFile';
import type { useOpenFile } from '../file/use-open-file';
import type { TypingFocus } from '../keyboard/use-typing-focus';
import { NextStepRow } from '../left/next-step-row';
import type { RowStandings } from '../list/use-row-standings';
import { DeskForm } from '../new-worktree/DeskForm';
import { NewWorktreeStage } from '../new-worktree/NewWorktreeStage';
import type { Opening } from '../open/use-opening';
import type { TaskRow, WhatIsOpen } from '../open/use-what-is-open';
import { PassingContext, type Passing } from '../pass/passing';
import type { NewTaskPage } from '../start/use-new-task-page';
import { SubagentStage } from '../talk/SubagentStage';
import { TaskStage } from '../TaskStage';
import { ProjectStage } from '../terminals/ProjectStage';
import type { useTerminalTab } from '../terminals/ProjectTabs';
import type { ProjectInFront } from '../terminals/use-project-in-front';
import { WebStage } from '../terminals/WebStage';
import type { Middle } from './use-middle';

export interface MiddleStageProps {
  monitor: Monitor;
  /** The same with each agent of a task under the task's name. */
  renamed: Monitor;
  state: DeskState;
  open: WhatIsOpen;
  front: ProjectInFront;
  opening: Opening;
  standings: RowStandings;
  middle: Middle;
  focus: TypingFocus;
  file: ReturnType<typeof useOpenFile>;
  newTask: NewTaskPage;
  /** Over the agent's terminal, where it asked while Atlas was closed. */
  askedMeanwhile: ReactNode;
  passing: Passing | null;
  terminalTab: ReturnType<typeof useTerminalTab>;
  nameOf: (row: TaskRow) => string;
  projectNameOf: (path: string) => string;
  isUnheard: (row: TaskRow) => boolean;
  idPrefix: string;
  /** What is left to do of the task, in one row while the panel that has it is folded. */
  nextStep: ReactNode;
  /** What the session of another terminal changed: whether a panel tells it, and over the middle where no panel fits. */
  changedElsewhere: { hasPanel: boolean; over: ReactNode; onSeeCommits: () => void };
  onChooseFolder: () => void;
}

/** What stands in the middle: a browser tab, a session of another terminal, the open task, or the project's own folder with the page of a new task over it. */
export function MiddleStage({ monitor, renamed, state, open: { elsewhere, row, isNothingChosen }, front, opening, standings, middle, focus, file, newTask, askedMeanwhile, passing, terminalTab, nameOf, projectNameOf, isUnheard, idPrefix, nextStep, changedElsewhere, onChooseFolder }: MiddleStageProps) {
  const { nowMs } = monitor;
  const { project, tabs } = front;
  const { webTab, web, plain, agentId, agentTalk, isInTalk, record, subagentsNow } = middle;
  if (webTab) {
    const terminals = row ? row.task.terminals.filter(({ isRunning }) => isRunning) : tabs.tabs;
    return <WebStage key={webTab.id} tab={webTab} terminals={terminals.map(({ id }) => id)} idPrefix={idPrefix} name={web.nameOf(webTab)} fieldRef={web.fieldRef} />;
  }
  if (elsewhere) {
    return (
      <ElsewhereStage
        key={elsewhere.key}
        monitor={renamed}
        session={elsewhere}
        hasPanel={changedElsewhere.hasPanel}
        changed={changedElsewhere.over}
        onSeeCommits={changedElsewhere.onSeeCommits}
        onWentOn={(where) => void opening.wentOnIn(where, elsewhere)}
      />
    );
  }
  if (row) {
    const { task, session } = row;
    const { view } = file;
    return (
      <PassingContext value={passing}>
        <NextStepRow value={nextStep}>
          {askedMeanwhile}
          <TaskStage
            key={task.id}
            task={task}
            plain={plain && { id: plain.id, name: terminalTab(plain.id, workDesk.numberOf(plain.id)).name }}
            idPrefix={idPrefix}
            name={nameOf(row)}
            desk={workDesk}
            state={state}
            isListed={session?.agent.isListed === true}
            isUnheard={isUnheard(row)}
            hasAnswered={state.answeredBack.has(agentId ?? '')}
            isAskedInTerminal={agentTalk.resumes === null && standings.asksInTerminal(row)}
            isElsewhere={runsElsewhere(task, session)}
            nowMs={nowMs}
            onChooseFolder={onChooseFolder}
            onLeave={focus.focusResult}
            file={view && ((isAskedAbove) => <OpenFile isInTalk={isInTalk} view={isAskedAbove ? { ...view, onAnswer: null } : view} />)}
            focusFile={focus.focusFile}
            agentTalk={agentTalk}
            record={record.subagent === null ? null : <SubagentStage key={record.subagent} subagent={record.subagent} agentTalk={agentTalk} now={subagentsNow} folder={task.folder} nowMs={nowMs} onClose={record.close} />}
            filePath={file.openPath}
            goesOn={middle.goesOn}
            sessionsReadAtMs={monitor.sessionsReadAtMs}
            onOpenTask={opening.openTaskById}
          />
        </NextStepRow>
      </PassingContext>
    );
  }
  if (!isNothingChosen) return null;
  const { presses } = opening;
  return (
    <>
      {front.isStartShown ? (
        <NewWorktreeStage testId="work-new-task" isWide>
          {/* On arrival the sentence has the typing focus, as from a press; the first press on New then counts as another. */}
          <DeskForm {...newTask.form} presses={presses === null ? 1 : presses && presses + 1} below={newTask.below} nowMs={nowMs} />
        </NewWorktreeStage>
      ) : null}
      {front.opensTerminal ? <ProjectStage key={project} project={project} name={projectNameOf(project)} tabs={tabs} isLarge={front.isLarge} startables={front.startables} nameOf={(id) => terminalTab(id, tabs.tabs.find((tab) => tab.id === id)?.number ?? 1).name} idPrefix={idPrefix} onLeave={focus.focusRow} /> : null}
    </>
  );
}
