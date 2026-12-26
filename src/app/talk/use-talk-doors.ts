import { useLayoutEffect, useRef, useState } from "react";

import type { TalkDoors } from "@/widgets/acp-chat-panel";

export function useTalkDoors(): TalkDoors {
  const [vaultAgentOpen, setVaultAgentOpen] = useState(false);
  const [acpChatOpen, setAcpChatOpen] = useState(false);
  const [acpDockFrameOpen, setAcpDockFrameOpen] = useState(false);
  const [enteredFolder, setEnteredFolder] = useState<string | null | undefined>(undefined);
  const acpDockFrameOpenRef = useRef(false);
  useLayoutEffect(() => {
    acpDockFrameOpenRef.current = acpDockFrameOpen;
  }, [acpDockFrameOpen]);
  return { vaultAgentOpen, setVaultAgentOpen, acpChatOpen, setAcpChatOpen, acpDockFrameOpen, setAcpDockFrameOpen, acpDockFrameOpenRef, enteredFolder, setEnteredFolder };
}
