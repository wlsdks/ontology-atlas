import { useEffect, useMemo } from "react";
import { NO_AGENT_MARKS } from "../../model/ambient/agent-marks/agent-marks";
import { agentMarksChangedAt, readAgentMarks, subscribeToAgentMarks } from "../../model/ambient/agent-marks/agent-marks-store";
import { AgentMotion } from "./agent-motion";

/**
 * The clocks of the agents' marks in `folder`, for the frame loop to step. Marks the folder already
 * holds are drawn at rest: a person who comes back to the map sees where things stand.
 */
export function useAgentMotion(folder: string | null, requestFrame: () => void): AgentMotion {
  const motion = useMemo(() => new AgentMotion(requestFrame), [requestFrame]);
  useEffect(() => {
    motion.rest(folder === null ? NO_AGENT_MARKS : readAgentMarks(folder));
    const stop = folder === null ? null : subscribeToAgentMarks(() => motion.tell(readAgentMarks(folder), agentMarksChangedAt(folder)));
    return () => {
      stop?.();
      motion.stop();
    };
  }, [folder, motion]);
  return motion;
}
