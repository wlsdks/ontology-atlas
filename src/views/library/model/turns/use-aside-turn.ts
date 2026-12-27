import { useCallback, useEffect } from "react";

import { useIsUnsent, type AgentTalkPanelProps } from "@/widgets/agent-talk-panel";

import type { useLibraryAgent } from "../../lib/agent/use-library-agent";
import type { useAnswerRefresh } from "../../lib/questions/use-answer-refresh";

type WorkReport = NonNullable<AgentTalkPanelProps["onTurnWorkChange"]>;
type StopReport = NonNullable<AgentTalkPanelProps["onTurnStopChange"]>;

/**
 * A turn the page itself follows needs no conversation on screen: a saved answer written again, which its
 * own page tells, and pages written on the Sources home. The page holds the turn's Stop; the conversation
 * opens only for what the person has to answer there, a permission or a sign-in.
 */
export function useAsideTurn({ agent, answerRefresh, isWritingPages, observeWork, reportStop }: {
  agent: Pick<ReturnType<typeof useLibraryAgent>, "openingRequest" | "setOpen">;
  answerRefresh: Pick<ReturnType<typeof useAnswerRefresh>, "running" | "lose" | "onStopChange">;
  isWritingPages: boolean;
  observeWork: WorkReport;
  reportStop: StopReport;
}): { onWorkChange: WorkReport; onStopChange: StopReport } {
  const { openingRequest, setOpen } = agent;
  const { running, lose, onStopChange } = answerRefresh;
  const isRewriting = running !== null;
  const isFollowed = isRewriting || isWritingPages;
  const isUnsent = useIsUnsent(openingRequest?.kind === "refresh" ? openingRequest.nonce : null);
  useEffect(() => {
    if (!isRewriting || !isUnsent) return;
    lose();
    setOpen(true);
  }, [isRewriting, isUnsent, lose, setOpen]);
  return {
    onWorkChange: useCallback((work) => {
      observeWork(work);
      if (isFollowed && work?.asking) setOpen(true);
    }, [isFollowed, observeWork, setOpen]),
    onStopChange: useCallback((stop) => {
      reportStop(stop);
      onStopChange(stop);
    }, [onStopChange, reportStop]),
  };
}
