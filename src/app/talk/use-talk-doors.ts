import { useLayoutEffect, useRef, useState } from "react";

import type { TalkDoors } from "@/widgets/agent-talk-panel";

export function useTalkDoors(): TalkDoors {
  const [vaultAgentOpen, setVaultAgentOpen] = useState(false);
  const [talkPanelOpen, setTalkPanelOpen] = useState(false);
  const [talkDockFrameOpen, setTalkDockFrameOpen] = useState(false);
  const [enteredFolder, setEnteredFolder] = useState<string | null | undefined>(undefined);
  const talkDockFrameOpenRef = useRef(false);
  useLayoutEffect(() => {
    talkDockFrameOpenRef.current = talkDockFrameOpen;
  }, [talkDockFrameOpen]);
  return { vaultAgentOpen, setVaultAgentOpen, talkPanelOpen, setTalkPanelOpen, talkDockFrameOpen, setTalkDockFrameOpen, talkDockFrameOpenRef, enteredFolder, setEnteredFolder };
}
