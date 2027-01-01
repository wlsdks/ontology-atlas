import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useTranslations } from 'use-intl';

import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { agentDoingOf, agentTerminalOf, inHeldOrder, rowNameOf, seenDoing, taskNamesOf, withNames, type Monitor, type WorkRow, workRowsOf } from '@/widgets/work-monitor';

import type { DeskState } from '../../../model/work/work-desk';
import { projectDesk, startedPrograms, workDesk } from '../desk';
import type { TaskSpell } from '../TaskState';

/** The rows of the list as Monitor and the desk tell them now, what each is called and what its agent does. */
export function useWorkRows(monitor: Monitor, state: DeskState) {
  const tool = useTranslations('workStatus.tool');
  const { nowMs, reading } = monitor;

  // Monitor's own clock: it stops while the page is hidden and moves at once when it is back.
  useEffect(() => void workDesk.refresh(), [nowMs]);
  useEffect(() => void workDesk.readLost(), []);

  const all = workRowsOf(state.tasks ?? [], monitor, state.endedAtMs, (id) => projectDesk.projectWith(id) !== null);
  const programs = useSyncExternalStore(startedPrograms.subscribe, startedPrograms.read);
  const wentOn = new Set([...programs.values()].map(({ program }) => program.goesOnWith));
  const read = { ...all, elsewhere: all.elsewhere.filter(({ key }) => !wentOn.has(key)) };
  // Until Monitor has read who waits, the list stands as it was left, so no row moves as a hand reaches for it.
  const lastLook = reading ? workDesk.lastLook() : null;
  const work = lastLook ? { ...read, rows: inHeldOrder(read.rows, lastLook.order) } : read;
  const root = lastLook?.root ?? monitor.root;
  useEffect(() => {
    if (!reading && state.tasks !== null) workDesk.keepLook({ order: work.rows.map(({ key }) => key), root: monitor.root });
  });
  const doing = new Map(work.rows.flatMap((row) => (row.kind === 'task' ? [[row.key, agentDoingOf(row, state.begun, monitor.sessionList)] as const] : [])));
  // Only a look of Monitor's tells it anything new: `nowMs` is its clock.
  const looked = useLatestRef(doing);
  useEffect(() => {
    if (!reading) workDesk.sawAgents(looked.current);
    void workDesk.tidyTabs();
  }, [looked, reading, nowMs]);
  const spellOf = (row: WorkRow): TaskSpell => {
    const { key } = row;
    const does = doing.get(key) ?? 'rests';
    const isReopened = row.kind === 'task' && state.reopened.has(agentTerminalOf(row.task)?.id ?? '');
    return { isReopened, doing: seenDoing(does, state.startingSinceMs[key], nowMs) };
  };

  const ownFolder = monitor.worktrees.find(({ mainCheckout }) => mainCheckout)?.id;
  // An agent without a name goes by its branch, which the project says over the row of one in its own folder.
  const nameOf = (row: WorkRow) => {
    if (row.kind === 'task') return rowNameOf(row);
    const { name, agent } = row.session;
    return name === '' || (agent.worktreeId === ownFolder && name === agent.branch) ? tool(agent.tool) : name;
  };

  // Beside the list a task's agent has the task's name, as in it, and keeps it once it ended.
  const taskNames = JSON.stringify(taskNamesOf(work.rows, monitor));
  const renamed = useMemo(() => withNames(monitor, JSON.parse(taskNames) as [string, string][]), [monitor, taskNames]);

  return { work, root, spellOf, nameOf, renamed };
}
