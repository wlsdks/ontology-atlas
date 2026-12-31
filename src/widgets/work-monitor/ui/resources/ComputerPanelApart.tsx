import { useMemo, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';

import type { MonitorSearch } from '@/shared/lib/navigation/screen-searches';

import type { MonitorGo } from '../../model/monitor-view';
import { useComputerFolder, useNamedMonitor } from '../../model/use-computer-read';
import { ComputerPanel } from './ComputerPanel';

/** This computer over a screen that is not Work: it reads what Work would, for as long as it stands, and takes the person nowhere. */
export function ComputerPanelApart({ onExited }: { onExited: () => void }) {
  const navigate = useNavigate({ from: '/$locale' });
  const { read, needsFolder, choose } = useComputerFolder();
  const [search, setSearch] = useState<MonitorSearch>({});
  const go = useMemo<MonitorGo>(() => ({
    openTab: (tab) => void navigate({ to: '/$locale/work-status/', search: { view: tab === 'sessions' ? undefined : tab } }),
    select: (session) => setSearch({ session: session ?? undefined }),
    nameTask: () => undefined,
    step: () => undefined,
  }), [navigate]);
  const monitor = useNamedMonitor({ ...read, search, go });
  return <ComputerPanel monitor={monitor} onChooseFolder={needsFolder ? choose : undefined} onExited={onExited} />;
}
