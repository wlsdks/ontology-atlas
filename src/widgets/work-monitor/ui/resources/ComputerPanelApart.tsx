import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';

import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';
import type { StartedTask } from '@/shared/lib/started-work/started-work-link';
import { startedWorkLink } from '@/shared/lib/started-work/tauri-started-work-link';
import { isUngranted } from '@/shared/lib/work-status/tauri-work-status';

import type { MonitorGo } from '../../model/monitor-view';
import { useMonitor } from '../../model/use-monitor';
import { useWorkRepository } from '../../model/use-work-repository';
import { useWorkStatus } from '../../model/use-work-status';
import { withTaskNames } from '../../model/tasks/task-names';
import { ComputerPanel } from './ComputerPanel';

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

/** This computer over a screen that is not Work: it reads what Work would, for as long as it stands, and takes the person nowhere. */
export function ComputerPanelApart({ onExited }: { onExited: () => void }) {
  const navigate = useNavigate({ from: '/$locale' });
  const { root, isRootKnown, vaultRoot, bound, readAttempt, choose } = useWorkRepository(true);
  const { snapshot } = useWorkStatus(root, readAttempt);
  const [search, setSearch] = useState<MonitorSearch>({});
  const go = useMemo<MonitorGo>(() => ({
    openTab: (tab) => void navigate({ to: '/$locale/work-status/', search: { view: tab === 'sessions' ? undefined : tab } }),
    select: (session) => setSearch({ session: session ?? undefined }),
    nameTask: () => undefined,
    setTimeline: () => undefined,
  }), [navigate]);
  const isGranted = root !== null && !isUngranted(snapshot?.status);
  const isUsable = snapshot?.status === 'ready';
  const monitor = useMonitor({ root: root ?? '', snapshot: isUsable ? snapshot : null, vaultRoot, codeFolder: bound.root, search, isUsable, computerRoot: isGranted && snapshot !== null ? root : null, hasList: false, go });
  const tasks = useStartedTasks();
  const named = useMemo(() => withTaskNames(monitor, tasks), [monitor, tasks]);
  return <ComputerPanel monitor={named} onTimeline={() => go.openTab('timeline')} onChooseFolder={(isRootKnown && root === null) || isUngranted(snapshot?.status) ? choose : undefined} onExited={onExited} />;
}
