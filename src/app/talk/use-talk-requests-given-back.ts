import { useEffect, useState } from "react";

import type { TalkRuntimes } from "@/widgets/acp-chat-panel";
import { mapConversationKey, useRequestGivenBack } from "@/widgets/acp-chat-panel";

const NO_NAME = () => undefined;

/** Gives back what the talk had yet to send as it or its folder goes, or as a screen's own conversation takes the seat. */
export function useTalkRequestsGivenBack({ vaultRoot, runtimeId, askedKey = null, askedLabel = null, ownKey, request, setRequest, onAskedGivenBack }: {
  vaultRoot: string | null;
  /** Null while no agent is ready to take the request. */
  runtimeId: string | null;
  /** The conversation of a question a screen asked beside the talk, while there is one. */
  askedKey?: string | null;
  /** What that question is about: its text opens with an instruction the person did not write. */
  askedLabel?: string | null;
  /** The screen's own conversation in the seat, which keeps its opening request until its screen shows it again. */
  ownKey: string | null;
  request: TalkRuntimes["agentOpeningRequest"];
  setRequest: TalkRuntimes["setAgentOpeningRequest"];
  onAskedGivenBack?: (nonce: number) => void;
}): void {
  // Its code may come after the request it is to send, and in development React unmounts and mounts a
  // new tree once: a request there from the start would be given back by nobody leaving.
  const [isSettled, setSettled] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- known only once the mount is over
  useEffect(() => setSettled(true), []);
  useRequestGivenBack({
    vaultRoot,
    keepKey: askedKey ?? (vaultRoot && mapConversationKey(vaultRoot, runtimeId ?? "")),
    request: isSettled && ownKey === null ? request : null,
    nameOf: ({ shown, text }) => shown ?? (askedKey === null ? null : askedLabel) ?? text,
    onGivenBack: (nonce) => {
      setRequest((current) => (current?.nonce === nonce ? null : current));
      if (askedKey !== null) onAskedGivenBack?.(nonce);
    },
  });
  useRequestGivenBack({ vaultRoot, keepKey: ownKey, request: null, nameOf: NO_NAME });
}
