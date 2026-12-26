import { useCallback } from "react";

import type { TalkDoors, TalkRuntimes } from "@/widgets/acp-chat-panel";

type Doors = Pick<TalkDoors, "acpDockFrameOpenRef" | "setAcpChatOpen" | "setAcpDockFrameOpen" | "setVaultAgentOpen" | "enteredFolder" | "setEnteredFolder">;

/** Opens and hides the talk's panel, and says whether the person went into this folder's talk: an open panel alone starts nothing and asks nothing. */
export function useTalkSeats({ folder, doors, setChatMounted }: { folder: string | null; doors: Doors } & Pick<TalkRuntimes, "setChatMounted">) {
  const { acpDockFrameOpenRef, setAcpChatOpen, setAcpDockFrameOpen, setVaultAgentOpen, enteredFolder, setEnteredFolder } = doors;
  /** Seats who answers in the open panel, and touches nothing else of the screen. */
  const seatDockOn = useCallback((usesRuntime: boolean) => {
    if (usesRuntime) {
      setChatMounted(true);
      if (!acpDockFrameOpenRef.current) setAcpChatOpen(false);
      setAcpDockFrameOpen(true);
      setVaultAgentOpen(false);
    } else {
      setAcpDockFrameOpen(false);
      setVaultAgentOpen(true);
      setAcpChatOpen(false);
    }
  }, [acpDockFrameOpenRef, setChatMounted, setAcpChatOpen, setAcpDockFrameOpen, setVaultAgentOpen]);
  const enter = useCallback(() => setEnteredFolder(folder), [folder, setEnteredFolder]);
  const hideDock = useCallback(() => {
    // Stays drawn through the close so its way out can run; `Surface` reports `onExited` to unmount.
    setChatMounted(true);
    setAcpDockFrameOpen(false);
    setVaultAgentOpen(false);
    setAcpChatOpen(false);
    setEnteredFolder(undefined);
  }, [setAcpChatOpen, setAcpDockFrameOpen, setChatMounted, setEnteredFolder, setVaultAgentOpen]);
  return { seatDockOn, hideDock, hasEntered: enteredFolder === folder, enter };
}
