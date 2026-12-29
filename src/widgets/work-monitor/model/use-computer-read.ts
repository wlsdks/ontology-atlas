import { useEffect, useMemo, useState } from 'react';

import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { isUngranted } from '@/shared/lib/work-status/tauri-work-status';

import type { Monitor } from './monitor-view';
import { withTaskNames } from './tasks/task-names';
import { useMonitor, type MonitorRead } from './use-monitor';
import { useWorkRepository } from './use-work-repository';
import { repositoryRootOf, useWorkStatus } from './use-work-status';

/** The tasks Atlas started, for the names their agents go by in Work. */
function useStartedTasks(): readonly StartedTask[] {
  const [tasks, setTasks] = useState<readonly StartedTask[]>([]);
  useEffect(() => {
    let isCurrent = true;
    startedWorkLink.list().then((list) => { if (isCurrent && list.is === 'done') setTasks(list.value); }, () => undefined);
    return () => { isCurrent = false; };
  }, []);
  return tasks;
}

type FolderRead = Omit<MonitorRead, 'search' | 'go'>;

/** The folder on whose grant this computer is read, outside Work: `read` is for `useNamedMonitor`. */
export function useComputerFolder(isNative = true): { read: FolderRead; isRootKnown: boolean; /** No folder may be read yet. */ needsFolder: boolean; choose: () => Promise<void> } {
  const { root, isRootKnown, vaultRoot, bound, readAttempt, choose } = useWorkRepository(isNative);
  const { snapshot, failure } = useWorkStatus(root, readAttempt);
  const isRefused = isUngranted(snapshot?.status);
  const isUsable = snapshot?.status === 'ready';
  return {
    read: { root: root ?? '', snapshot: isUsable ? snapshot : null, vaultRoot, codeFolder: bound.root, isUsable, computerRoot: root !== null && !isRefused ? repositoryRootOf(root) : null, isRepositoryRead: snapshot !== null || failure !== null, hasList: false },
    isRootKnown,
    needsFolder: (isRootKnown && root === null) || isRefused,
    choose,
  };
}

/** What `useMonitor` reads, each agent of a task by the task's name. */
export function useNamedMonitor(read: MonitorRead): Monitor {
  const monitor = useMonitor(read);
  const tasks = useStartedTasks();
  return useMemo(() => withTaskNames(monitor, tasks), [monitor, tasks]);
}
