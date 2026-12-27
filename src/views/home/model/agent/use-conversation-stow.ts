import { useCallback, useEffect, useRef, useState } from "react";

import { useLatestRef } from "@/shared/lib/use-latest-ref";

import type { CodeReaderRoom } from "../inspector/use-code-reader-room";

/** Which of the dock's doors were open when the conversation was put away. */
export interface ConversationDoors {
  talkDockFrameOpen: boolean;
  vaultAgentOpen: boolean;
  talkPanelOpen: boolean;
}

interface Options {
  room: Pick<CodeReaderRoom, "state" | "withdraw">;
  agentDockOpen: boolean;
  doors: ConversationDoors;
  setTalkDockFrameOpen: (open: boolean) => void;
  setVaultAgentOpen: (open: boolean) => void;
  setTalkPanelOpen: (open: boolean) => void;
  setChatMounted: (mounted: boolean) => void;
}

/**
 * Puts the conversation away while the code reader holds its room and brings it back as it was
 * when the reader closes. Only the doors close: the request, draft and an answer still being
 * written stay. Opening the conversation meanwhile takes the room back, and nothing is restored.
 * Returns whether it is put away, so a closed door does not stop its answer, and whether it came
 * back on its own, so it leaves focus where the person is; `comesBack` says so of one that opens
 * because it was left open.
 */
export function useConversationStow({
  room,
  agentDockOpen,
  doors,
  setTalkDockFrameOpen,
  setVaultAgentOpen,
  setTalkPanelOpen,
  setChatMounted,
}: Options): { putAway: boolean; returnedOnItsOwn: boolean; comesBack: () => void } {
  const stowedRef = useRef<ConversationDoors | null>(null);
  const doorsRef = useLatestRef(doors);
  const dockWasOpenRef = useRef(agentDockOpen);
  const [returnedOnItsOwn, setReturnedOnItsOwn] = useState(false);
  const { state, withdraw } = room;

  useEffect(() => {
    if (state === "held") {
      if (stowedRef.current !== null) return;
      stowedRef.current = { ...doorsRef.current };
      setTalkDockFrameOpen(false);
      setVaultAgentOpen(false);
      setTalkPanelOpen(false);
      return;
    }
    const stowed = stowedRef.current;
    stowedRef.current = null;
    if (state !== "none" || stowed === null) return;
    if (!stowed.talkDockFrameOpen && !stowed.vaultAgentOpen && !stowed.talkPanelOpen) return;
    setReturnedOnItsOwn(true);
    setChatMounted(true);
    setTalkDockFrameOpen(stowed.talkDockFrameOpen);
    setVaultAgentOpen(stowed.vaultAgentOpen);
    setTalkPanelOpen(stowed.talkPanelOpen);
  }, [state, doorsRef, setTalkDockFrameOpen, setVaultAgentOpen, setTalkPanelOpen, setChatMounted]);

  useEffect(() => {
    const dockWasOpen = dockWasOpenRef.current;
    dockWasOpenRef.current = agentDockOpen;
    if (dockWasOpen && !agentDockOpen) setReturnedOnItsOwn(false);
    if (!dockWasOpen && agentDockOpen && state === "held" && stowedRef.current !== null) {
      stowedRef.current = null;
      withdraw();
    }
  }, [state, agentDockOpen, withdraw]);

  // While the reader holds the room the doors are closed only to make it; the room is withdrawn
  // the moment the person opens the conversation, so a close then is theirs.
  const comesBack = useCallback(() => setReturnedOnItsOwn(true), []);
  return { putAway: state === "held", returnedOnItsOwn, comesBack };
}
