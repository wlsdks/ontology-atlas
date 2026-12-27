import { useCallback } from "react";

import type { TalkDoors, TalkRuntimes } from "@/widgets/agent-talk-panel";

type Doors = Pick<TalkDoors, "talkDockFrameOpenRef" | "setTalkPanelOpen" | "setTalkDockFrameOpen" | "setVaultAgentOpen" | "enteredFolder" | "setEnteredFolder">;

/** Opens and hides the talk's panel, and says whether the person went into this folder's talk: an open panel alone starts nothing and asks nothing. */
export function useTalkSeats({ folder, doors, setChatMounted }: { folder: string | null; doors: Doors } & Pick<TalkRuntimes, "setChatMounted">) {
  const { talkDockFrameOpenRef, setTalkPanelOpen, setTalkDockFrameOpen, setVaultAgentOpen, enteredFolder, setEnteredFolder } = doors;
  /** Seats who answers in the open panel, and touches nothing else of the screen. */
  const seatDockOn = useCallback((usesRuntime: boolean) => {
    if (usesRuntime) {
      setChatMounted(true);
      if (!talkDockFrameOpenRef.current) setTalkPanelOpen(false);
      setTalkDockFrameOpen(true);
      setVaultAgentOpen(false);
    } else {
      setTalkDockFrameOpen(false);
      setVaultAgentOpen(true);
      setTalkPanelOpen(false);
    }
  }, [talkDockFrameOpenRef, setChatMounted, setTalkPanelOpen, setTalkDockFrameOpen, setVaultAgentOpen]);
  const enter = useCallback(() => setEnteredFolder(folder), [folder, setEnteredFolder]);
  const hideDock = useCallback(() => {
    // Stays drawn through the close so its way out can run; `Surface` reports `onExited` to unmount.
    setChatMounted(true);
    setTalkDockFrameOpen(false);
    setVaultAgentOpen(false);
    setTalkPanelOpen(false);
    setEnteredFolder(undefined);
  }, [setTalkPanelOpen, setTalkDockFrameOpen, setChatMounted, setEnteredFolder, setVaultAgentOpen]);
  return { seatDockOn, hideDock, hasEntered: enteredFolder === folder, enter };
}
