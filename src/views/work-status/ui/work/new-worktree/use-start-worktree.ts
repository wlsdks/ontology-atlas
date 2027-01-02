import { useTranslations } from 'use-intl';

import { sleep } from '@/shared/lib/scheduling/sleep';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { agentOf } from '@/shared/lib/started-work/task-agents';
import { newWorktreeWindow } from '@/shared/lib/work-status/new-worktree-window';
import { useToast } from '@/shared/ui/toast/toast';

import { stageTerminalOf } from '../../../model/work/task-terminals';
import { agentTerminalOf, pageAsks, runsAgent, useTaskAgentName } from '@/widgets/work-monitor';
import { workDesk } from '../desk';

/** An agent that was given a request and is not heard this long after its start most likely asks whether to trust the folder. */
const UNHEARD_MS = 12_000;

const taskOf = (id: string): StartedTask | null => workDesk.read().tasks?.find((task) => task.id === id) ?? null;

const isInSight = (id: string): boolean => {
  const { isPlaced, open } = workDesk.read();
  return isPlaced && open === id;
};

/** Whether something of the agent was heard within the time a start takes. What it asks is heard too. */
async function isHeard(id: string): Promise<boolean> {
  const stop = pageAsks.subscribe(() => {});
  await sleep(UNHEARD_MS);
  const { standings, asks } = pageAsks.read();
  stop();
  const task = taskOf(id);
  const terminal = task && agentTerminalOf(task);
  // One that ended, or was taken off meanwhile, asks nothing.
  if (!terminal || !runsAgent(terminal)) return true;
  return standings[terminal.id] !== undefined || asks.some((ask) => ask.task === id);
}

/** Who pressed for this terminal types on in it; whoever has put the cursor elsewhere meanwhile keeps it there. */
function typeInTerminal(task: StartedTask) {
  const terminal = stageTerminalOf(task);
  const { activeElement } = document;
  if (terminal && (activeElement === document.body || activeElement?.matches('[data-new-worktree]'))) workDesk.terminal(terminal.id).focus();
}

export interface StartWatch {
  boxKey: string;
  place: string;
  /** The name it is made with, for what is said of a start that was refused. */
  branch: string;
  onListed?: (id: string) => void;
  /** The form still stands, and says itself what went wrong. */
  isWatched: () => boolean;
}

/**
 * Starts what a box says and tells of the end wherever the person is by then: they may have closed the window, or
 * gone to another screen, long before a large repository is checked out. `onTask` leads to a task.
 */
export function useStartWorktree(onTask: (id: string) => void) {
  const t = useTranslations('workStatus.startWork.notice');
  const toast = useToast();
  const nameOfAgent = useTaskAgentName();

  async function tellOfTrust(task: StartedTask) {
    if (await isHeard(task.id)) return;
    if (!isInSight(task.id)) toast.show(t(agentOf(task.program)?.asksToTrustHooks ? 'asksHooks' : 'trust', { branch: task.branch, program: nameOfAgent(task.program) }), 'warning', { label: t('check'), onClick: () => onTask(task.id) }, { offer: task.id });
  }

  /** The task it became, one that failed too; `null` where nothing was started and the box says why. */
  return async ({ boxKey, place, branch, onListed, isWatched }: StartWatch): Promise<StartedTask | null> => {
    const hasRequest = (workDesk.read().boxes[boxKey]?.text ?? '').trim() !== '';
    const id = await workDesk.startBox(boxKey, place, onListed);
    const task = id === null ? null : taskOf(id);
    if (task === null) {
      // What they wrote is back in the box, which says why.
      if (!isWatched()) toast.show(t('failed', { branch }), 'error', { label: t('show'), onClick: newWorktreeWindow.open });
      return null;
    }
    const isMade = task.phase.is === 'ready';
    if (isInSight(task.id)) typeInTerminal(task);
    else if (isMade) toast.show(t('made', { branch: task.branch }), 'success', { label: t('open'), onClick: () => onTask(task.id) }, { offer: task.id });
    else if (!isWatched()) toast.show(t('failed', { branch: task.branch }), 'error', { label: t('show'), onClick: () => onTask(task.id) }, { offer: task.id });
    if (isMade && !task.isWithoutAgent && hasRequest) void tellOfTrust(task);
    return task;
  };
}
