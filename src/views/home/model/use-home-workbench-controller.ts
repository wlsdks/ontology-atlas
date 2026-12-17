import { useLayoutEffect, useRef, useState } from "react";

export function useHomeWorkbenchController() {
  const [vaultAgentOpen, setVaultAgentOpen] = useState(false);
  const [acpChatOpen, setAcpChatOpen] = useState(false);
  const [acpDockFrameOpen, setAcpDockFrameOpen] = useState(false);
  const acpDockFrameOpenRef = useRef(false);
  useLayoutEffect(() => {
    acpDockFrameOpenRef.current = acpDockFrameOpen;
  }, [acpDockFrameOpen]);

  return {
    vaultAgentOpen,
    setVaultAgentOpen,
    acpChatOpen,
    setAcpChatOpen,
    acpDockFrameOpen,
    setAcpDockFrameOpen,
    acpDockFrameOpenRef,
  };
}
