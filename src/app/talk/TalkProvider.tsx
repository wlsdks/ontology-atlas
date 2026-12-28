import { useLayoutEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';

import { useLocalVault } from '@/entities/vault-session';
import { createTalkScreens, TalkContext, type AppTalk } from '@/widgets/agent-talk-panel';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { useTalkDoors } from './use-talk-doors';
import { useTalkRuntimes } from './use-talk-runtimes';

const never = () => 0;
const no = () => false;

/** Holds the app's one talk above the screens. Leaving the folder ends it; leaving a screen does not. */
export function TalkProvider({ children }: { children: ReactNode }) {
  const { handle } = useLocalVault('handle');
  const folder = handle ? getTauriVaultRootPath(handle) ?? null : null;
  const [screens] = useState(createTalkScreens);
  const visits = useSyncExternalStore(screens.subscribe, screens.visits, never);
  const isOnShow = useSyncExternalStore(screens.subscribe, screens.isOnShow, no);
  const doors = useTalkDoors();
  const runtimes = useTalkRuntimes({ setTalkPanelOpen: doors.setTalkPanelOpen, vaultRoot: folder, visits, isOnShow });
  const [seatedFolder, setSeatedFolder] = useState(folder);
  if (seatedFolder !== folder) {
    setSeatedFolder(folder);
    if (seatedFolder !== null) {
      doors.setVaultAgentOpen(false);
      doors.setTalkDockFrameOpen(false);
      doors.setTalkPanelOpen(false);
      doors.setEnteredFolder(undefined);
    }
  }
  // The chat's frame draws nothing without its agent, and the other panel holds the ways to connect one. Here and
  // not in the screens, so it holds whichever of them is on show as the sign-in goes.
  if (doors.talkDockFrameOpen && runtimes.agentRuntime === null) {
    doors.setTalkDockFrameOpen(false);
    doors.setTalkPanelOpen(false);
    doors.setVaultAgentOpen(true);
  }
  useLayoutEffect(() => screens.opened(folder), [folder, screens]);
  const talk = useMemo<AppTalk>(() => ({ folder, doors, runtimes, screens }), [folder, doors, runtimes, screens]);
  return <TalkContext.Provider value={talk}>{children}</TalkContext.Provider>;
}
