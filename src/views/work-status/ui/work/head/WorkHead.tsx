import { Minimize2 } from 'lucide-react';
import type { ReactNode, RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { standsIn } from '@/features/projects-folder';
import { cn } from '@/shared/lib/cn';
import { IconButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { runsAgent, waitsForPerson, WorkStatusReads, type Monitor, type SessionListLine, type WorkRow } from '@/widgets/work-monitor';

import type { TaskProjects } from '../../../model/work/task-projects';
import type { DeskState } from '../../../model/work/work-desk';
import { BackTab, BoardTab } from '../board/BoardTab';
import { BoardCleanup } from '../board/CleanupButton';
import { projectDesk, workDesk } from '../desk';
import type { RowStandings } from '../list/use-row-standings';
import type { Middle } from '../middle/use-middle';
import type { Opening } from '../open/use-opening';
import type { WhatIsOpen } from '../open/use-what-is-open';
import { PanelButton } from '../panels/PanelButton';
import type { Panels } from '../panels/use-panels';
import { TalkSwitch } from '../talk/TalkSwitch';
import { ProjectTabs } from '../terminals/ProjectTabs';
import { TaskTabs } from '../terminals/TaskTabs';
import type { ProjectInFront } from '../terminals/use-project-in-front';
import { NAME_CLASS, RESULT_WIDTH } from '../work-classes';
import type { OpenPanels } from '../panels/panels';
import { SplitMenu, type SplitMenuProps } from '../sides/SplitMenu';
import type { ResultMark } from './ResultMarks';
import { SizeOffer } from './SizeOffer';
import { TaskBranch } from './TaskBranch';
import { TaskTicket } from './TaskTicket';
import { WaitingMark } from './WaitingMark';

/** From the list's right edge: its button, and what stands over the middle. */
export const LIST_BUTTON_X = -36;
const HEAD_X = 8;
/** What is in it wraps to a line nobody sees once less than its own least width is left, so no name is cut to one letter. */
const GONE_UNDER_ITS_LEAST_WIDTH = "flex h-7 flex-wrap overflow-hidden before:h-full before:w-0 before:content-['']";

/** Where the tabs of the right one begin: over its box, whose half of the middle depends on the panels that stand. */
const secondSideX = ({ list, result }: OpenPanels): string => `calc(50% + 8px${list ? '' : ' + 4px - var(--work-list-w) / 2'}${result ? ` + 4px - ${RESULT_WIDTH} / 2` : ''})`;

export interface WorkHeadProps {
  monitor: Monitor;
  state: DeskState;
  root: string;
  projects: TaskProjects | null;
  open: WhatIsOpen;
  front: ProjectInFront;
  opening: Opening;
  standings: RowStandings;
  middle: Middle;
  panels: Panels;
  rows: readonly WorkRow[];
  nameOf: (row: WorkRow) => string;
  projectNameOf: (path: string) => string;
  idPrefix: string;
  /** The worktrees of the repository can be opened. */
  hasBoard: boolean;
  readsLine: SessionListLine | undefined;
  ticketsOf: string | null;
  isInGit: boolean;
  hasResult: boolean;
  /** What the folded result would say; `null` where nothing is folded. */
  marks: readonly ResultMark[] | null;
  /** The words under the task offer to take it off. */
  takesOffBelow: boolean;
  onFocusTab: () => void;
  /** The tabs of each side while two stand in the middle; `second` where the two stand side by side and its own box lies under it. */
  sideHeads: { first: ReactNode; second: ReactNode } | null;
  /** What may be put beside the open task; `null` where none is open. */
  splitMenu: SplitMenuProps | null;
  /** The task at the other side. */
  beside: string | null;
  nameRef: RefObject<HTMLButtonElement | null>;
}

/** The title bar over Work: whose the middle is with its tabs, who waits while the list is folded, and what turns the middle or folds a panel. */
export function WorkHead({ monitor, state, root, projects, open: { place, openTask, elsewhere, row, task, chosen, isNothingChosen }, front, opening, standings: { standsOf }, middle, panels: { open: stands, press: fold, listButtonRef, resultButtonRef }, rows, nameOf, projectNameOf, idPrefix, hasBoard, readsLine, ticketsOf, isInGit, hasResult, marks, takesOffBelow, onFocusTab, sideHeads, splitMenu, beside, nameRef }: WorkHeadProps) {
  const t = useTranslations('workStatus.startWork');
  const tool = useTranslations('workStatus.tool');
  const ofRules = useTranslations('ruleVersions');
  const { nowMs, go } = monitor;
  const { project } = front;
  const { web, plain, webTab, inSight, agentTalk, isCovered, canChoosePlace } = middle;
  const behind = rows.find(({ key }) => key === openTask);
  const waiting = stands.list ? [] : rows.filter((one) => one.key !== chosen && one.key !== beside && waitsForPerson(one.session));
  const longest = waiting[0];
  const standsHere = row && standsOf(row);
  const waitingMark = longest && !place && waitsForPerson(longest.session) ? <WaitingMark name={projects ? `${projects.nameOf(longest.kind === 'task' ? longest.task.repository : front.placeOf(longest.session))} · ${nameOf(longest)}` : nameOf(longest)} session={longest.session} more={waiting.length - 1} nowMs={nowMs} onPress={() => opening.openRow(longest)} /> : null;
  const resultButton = hasResult ? (
    <PanelButton
      ref={resultButtonRef}
      panel="result"
      isOpen={stands.result}
      onPress={() => fold('result')}
      said={marks?.map(({ said }) => said).join(', ')}
      marks={marks && marks.length > 0 ? <span className="motion-swap-in motion-reduce:[animation:none] flex items-center gap-3.5 whitespace-nowrap pl-2 pr-3.5 text-body leading-body">{marks.map(({ key, shown: mark }) => <span key={key} data-mark={key}>{mark}</span>)}</span> : null}
    />
  ) : null;
  const split = splitMenu === null ? null : <SplitMenu {...splitMenu} />;
  const listButton = (
    <div className="absolute inset-y-0 flex items-center" style={{ left: `calc(var(--work-list-w) + ${LIST_BUTTON_X}px)` }}>
      <PanelButton ref={listButtonRef} panel="list" isOpen={stands.list} onPress={() => fold('list')} />
    </div>
  );
  if (sideHeads) {
    return (
      <>
        {listButton}
        <div className="absolute inset-y-0 right-2 flex items-center" style={{ left: `calc(var(--work-list-w) + ${HEAD_X}px)` }}>
          <div className={cn('flex min-w-0 items-center gap-4 pr-4', sideHeads.second ? 'flex-none' : 'flex-1')} style={sideHeads.second ? { width: secondSideX(stands) } : undefined}>
            {hasBoard ? <BoardTab isOpen={false} onPress={() => go.openTab('worktrees')} /> : null}
            {sideHeads.first}
          </div>
          <div className={cn('flex min-w-0 items-center gap-2', sideHeads.second ? 'flex-1' : 'flex-none')}>
            {sideHeads.second}
            {waitingMark}
            {split}
            {resultButton}
          </div>
        </div>
      </>
    );
  }
  return (
    <>
      {place ? null : listButton}
      <div className="absolute inset-y-0 right-2 flex items-center gap-4" style={{ left: `calc(var(--work-list-w) + ${HEAD_X}px)` }}>
        {hasBoard ? <BoardTab isOpen={place !== null} onPress={() => go.openTab(place ? 'sessions' : 'worktrees')} /> : null}
        {place ? <BackTab name={behind ? nameOf(behind) : projectNameOf(project)} onPress={() => go.openTab('sessions')} /> : null}
        {row && task ? (
          <TaskTabs
            key={task.id}
            task={task}
            name={nameOf(row)}
            shownPlain={plain?.id ?? null}
            isAsking={standsHere ? standsHere.is === 'waits' : waitsForPerson(row.session)}
            web={web}
            state={state}
            agents={front.startables?.agents ?? []}
            idPrefix={idPrefix}
            isTakenOffBelow={takesOffBelow}
            onFocus={onFocusTab}
            nameRef={nameRef}
          />
        ) : elsewhere ? <h2 title={elsewhere.name} className={cn(NAME_CLASS, 'flex items-center')}><span className="truncate">{elsewhere.name}</span></h2> : isNothingChosen && front.opensTerminal ? <ProjectTabs key={project} project={project} name={projectNameOf(project)} tabs={front.tabs} isLarge={front.isLarge} web={web} startables={front.startables} idPrefix={idPrefix} /> : null}
        {task && projects && !standsIn(task.repository, root) ? <span title={task.repository} data-testid="work-of-project" className={cn('min-w-0 max-w-32 shrink-999 text-body leading-body text-[color:var(--color-text-secondary)]', GONE_UNDER_ITS_LEAST_WIDTH)}><span className="flex h-7 min-w-14 max-w-full items-center"><span className="truncate">{projects.nameOf(task.repository)}</span></span></span> : null}
        {task ? <span title={task.folder} data-testid="work-branch" className={cn('-ml-1 min-w-0 max-w-80 shrink-999 text-[color:var(--color-text-tertiary)]', GONE_UNDER_ITS_LEAST_WIDTH)}><TaskBranch task={task} isInGit={isInGit && monitor.worktrees.some(({ path }) => path === task.folder)} /></span> : null}
        {task ? <TaskTicket task={task} shown={ticketsOf} /> : null}
        {elsewhere?.agent.tool === 'atlas' ? <span className="flex-none text-body leading-body text-[color:var(--color-text-tertiary)]">{tool('atlas')}</span> : null}
        {task?.rules && !task.rules.refused ? <span data-testid="work-rules" title={task.terminals.some(runsAgent) ? ofRules('whileRuns', { number: task.rules.version }) : undefined} className="flex-none text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">{ofRules('rules', { number: task.rules.version })}</span> : null}
        {waitingMark}
        <span className="flex-1" />
        <SizeOffer terminal={inSight && (plain || !middle.isInTalk) ? workDesk.terminal(inSight) : front.isLarge && !webTab && front.tabs.shown ? projectDesk.terminal(front.tabs.shown) : null} />
        {front.isLarge ? <IconButton label={t('start.shrink')} title={t('start.shrink')} size="md" data-testid="work-terminal-shrink" onClick={() => opening.startNew()}><Minimize2 size={ICON_SIZE.md} aria-hidden /></IconButton> : null}
        {place ? <BoardCleanup monitor={monitor} /> : null}
        {/* Beside the worktrees too: on Linux this computer has no row, and nowhere else are the sessions switched on again. */}
        {place && readsLine ? <WorkStatusReads line={readsLine} choices={monitor.switches} /> : null}
        {/* Over the open result, so that what is said of a terminal stands over the terminal; it gives way before anything is cut. */}
        {hasResult && stands.result ? <span className="-ml-4 min-w-0 shrink-999 basis-[calc(clamp(20rem,22vw,23.75rem)-34px)]" /> : null}
        {canChoosePlace || (!isCovered && agentTalk.offer === 'first') ? <TalkSwitch place={agentTalk.place} isLocked={!canChoosePlace} onChoose={middle.turnTo} /> : null}
        {split}
        {resultButton}
      </div>
    </>
  );
}
