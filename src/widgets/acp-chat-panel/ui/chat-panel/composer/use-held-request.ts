import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';

import type { HeldRequest, SeatedDetail, SessionState } from '../chat-panel-props';
import { heldRequestStillMeant } from './outgoing-request';

/**
 * A request pressed while the agent starts is kept and goes out once, when it is ready. If it stops
 * being meant it returns to a composer instead: this one's when the connection is stopped, and the
 * next tool's when the person switches to another, whose panel is handed it (`handedRequests`).
 */
export function useHeldRequest({
  runtimeId,
  vaultRoot,
  status,
  connectStopped,
  setDraft,
  setSeatedDetail,
  sendAsPerson,
  setNextStepsDismissed,
  onTypedRequestChange,
  onTypedRequestSettled,
  handedRequests,
  takeHandedRequests,
}: {
  runtimeId: string;
  vaultRoot: string | null;
  status: SessionState['status'];
  connectStopped: boolean;
  setDraft: Dispatch<SetStateAction<string>>;
  setSeatedDetail: Dispatch<SetStateAction<SeatedDetail | null>>;
  sendAsPerson: (text: string) => void;
  setNextStepsDismissed: (dismissed: boolean) => void;
  onTypedRequestChange?: (held: HeldRequest | null, takeBack?: () => void) => void;
  onTypedRequestSettled?: () => void;
  handedRequests?: readonly unknown[];
  takeHandedRequests?: () => readonly HeldRequest[];
}) {
  // A kept panel's composer may be out of sight, so its keeper hands the words back once it shows.
  const kept = onTypedRequestSettled !== undefined;
  const [heldRequest, setHeldRequest] = useState<HeldRequest | null>(null);
  const returnHeldToComposer = useCallback((held: HeldRequest) => {
    setDraft((current) => (current.trim() ? `${held.lead}\n\n${current}` : held.lead));
    setSeatedDetail((current) => current ?? held.seatedDetail);
  }, [setDraft, setSeatedDetail]);
  if (heldRequest && !heldRequestStillMeant(heldRequest, { runtimeId, vaultRoot, connectStopped, status })) {
    setHeldRequest(null);
    if (!kept) returnHeldToComposer(heldRequest);
  }
  useEffect(() => {
    onTypedRequestChange?.(heldRequest, () => setHeldRequest(null));
  }, [onTypedRequestChange, heldRequest]);
  useEffect(() => {
    if (handedRequests?.length) takeHandedRequests?.().forEach(returnHeldToComposer);
  }, [handedRequests, returnHeldToComposer, takeHandedRequests]);
  const sendHeldRequest = useCallback((held: HeldRequest) => {
    onTypedRequestSettled?.();
    setHeldRequest(null);
    setNextStepsDismissed(false);
    sendAsPerson(held.text);
  }, [onTypedRequestSettled, sendAsPerson, setNextStepsDismissed]);
  const returnHeld = useCallback(() => {
    if (!heldRequest) return;
    onTypedRequestSettled?.();
    setHeldRequest(null);
    returnHeldToComposer(heldRequest);
  }, [heldRequest, onTypedRequestSettled, returnHeldToComposer]);
  /** For a request that another one overtakes, wherever the panel stands. */
  const giveHeldUp = useCallback(() => {
    if (kept) setHeldRequest(null);
    else returnHeld();
  }, [kept, returnHeld]);

  return { heldRequest, setHeldRequest, sendHeldRequest, returnHeld, giveHeldUp };
}
