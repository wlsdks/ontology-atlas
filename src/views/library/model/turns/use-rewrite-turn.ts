import { useCallback, useEffect } from "react";

import { useIsUnsent, type AcpChatPanelProps } from "@/widgets/acp-chat-panel";

import type { useLibraryAgent } from "../../lib/agent/use-library-agent";
import type { useAnswerRefresh } from "../../lib/questions/use-answer-refresh";

type WorkReport = NonNullable<AcpChatPanelProps["onTurnWorkChange"]>;
type StopReport = NonNullable<AcpChatPanelProps["onTurnStopChange"]>;

/**
 * A saved answer is written again with the conversation shut: its page says how far it is and holds its
 * Stop. The conversation opens only for what the person has to answer there, a permission or a sign-in.
 */
export function useRewriteTurn({ agent, answerRefresh, observeWork, reportStop }: {
  agent: Pick<ReturnType<typeof useLibraryAgent>, "openingRequest" | "setOpen">;
  answerRefresh: Pick<ReturnType<typeof useAnswerRefresh>, "running" | "lose" | "onStopChange">;
  observeWork: WorkReport;
  reportStop: StopReport;
}): { onWorkChange: WorkReport; onStopChange: StopReport } {
  const { openingRequest, setOpen } = agent;
  const { running, lose, onStopChange } = answerRefresh;
  const isWriting = running !== null;
  const isUnsent = useIsUnsent(openingRequest?.kind === "refresh" ? openingRequest.nonce : null);
  useEffect(() => {
    if (!isWriting || !isUnsent) return;
    lose();
    setOpen(true);
  }, [isUnsent, isWriting, lose, setOpen]);
  return {
    onWorkChange: useCallback((work) => {
      observeWork(work);
      if (isWriting && work?.asking) setOpen(true);
    }, [isWriting, observeWork, setOpen]),
    onStopChange: useCallback((stop) => {
      reportStop(stop);
      onStopChange(stop);
    }, [onStopChange, reportStop]),
  };
}
