import type { TalkOffer } from "@/widgets/agent-talk-panel";

import { followSession } from "./agent-marks/use-agent-work";

/** The app's talk marks what its agent reads and writes, for the map to draw. */
export const tellSession: TalkOffer["onSessionTold"] = (told, folder, runtime) => {
  followSession({ agentId: `map:${folder}:${runtime.id}`, agentName: runtime.label, runtimeId: runtime.id, folder }, told);
};
