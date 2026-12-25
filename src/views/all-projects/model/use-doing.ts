import { useMemo, useSyncExternalStore } from 'react';

import type { Opened } from '@/shared/contract/projects-folder';
import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';
import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';
import { runningTurns } from '@/shared/lib/agent-chat/running-turns';

import { doingByProject, type Doing } from './project-doing';

/** What an agent does in each open project, as the conversations of this window tell it: one that writes holds its folder, and one that only reads is told as running. */
export function useDoing(opened: Opened | null): ReadonlyMap<string, Doing> {
  const waits = useSyncExternalStore(chatWaits.subscribe, chatWaits.read, chatWaits.readServer);
  const turns = useSyncExternalStore(runningTurns.subscribe, runningTurns.read, runningTurns.read);
  const holds = useSyncExternalStore(folderHolds.subscribe, folderHolds.read, folderHolds.read);
  return useMemo(() => (opened ? doingByProject(opened, waits.values(), [...turns, ...holds].map(({ folder }) => folder)) : new Map()), [opened, waits, turns, holds]);
}
