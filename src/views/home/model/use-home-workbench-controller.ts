import { LG_BREAKPOINT_PX, useViewportBelow } from "@/shared/lib/use-viewport-below";
import { useLayoutEffect, useRef, useState } from "react";

export function useHomeWorkbenchController() {
  const [vaultAgentOpen, setVaultAgentOpen] = useState(false);
  const [acpChatOpen, setAcpChatOpen] = useState(false);
  const [acpDockFrameOpen, setAcpDockFrameOpen] = useState(false);
  const agentDockUsesSheet = useViewportBelow(LG_BREAKPOINT_PX);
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
    agentDockUsesSheet,
  };
}
