import { useEffect, useState } from 'react';

import { useRequestGivenBack } from '../left-request';
import { mapConversationKey } from '../map-conversation';
import type { AskedBeside, TalkRuntimes } from './talk-types';

const NO_NAME = () => undefined;

/** Gives back what the talk had yet to send as it or its folder goes, or as a screen's own conversation takes the seat. */
export function useTalkRequestsGivenBack({ vaultRoot, runtimeId, asked = null, ownKey, request, setRequest, isHandedOver }: {
  vaultRoot: string | null;
  /** Null while no agent is ready to take the request. */
  runtimeId: string | null;
  /** The question a screen asked beside the talk, whose own conversation takes the request. */
  asked?: Pick<AskedBeside, 'key' | 'label' | 'refuse'> | null;
  /** The screen's own conversation in the seat, which keeps its opening request until its screen shows it again. */
  ownKey: string | null;
  request: TalkRuntimes['agentOpeningRequest'];
  setRequest: TalkRuntimes['setAgentOpeningRequest'];
  /** Another seat looks after the request by the time this one goes. */
  isHandedOver?: () => boolean;
}): void {
  // Its code may come after the request it is to send, and in development React unmounts and mounts a
  // new tree once: a request there from the start would be given back by nobody leaving.
  const [isSettled, setSettled] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- known only once the mount is over
  useEffect(() => setSettled(true), []);
  useRequestGivenBack({
    vaultRoot,
    keepKey: asked?.key ?? (vaultRoot && mapConversationKey(vaultRoot, runtimeId ?? '')),
    request: isSettled && ownKey === null ? request : null,
    // A question's text opens with an instruction the person did not write.
    nameOf: ({ shown, text }) => shown ?? asked?.label ?? text,
    onGivenBack: (nonce) => {
      setRequest((current) => (current?.nonce === nonce ? null : current));
      asked?.refuse(nonce);
    },
    isHandedOver,
  });
  useRequestGivenBack({ vaultRoot, keepKey: ownKey, request: null, nameOf: NO_NAME, isHandedOver });
}
