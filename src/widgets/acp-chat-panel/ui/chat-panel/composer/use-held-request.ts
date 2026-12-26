import { useCallback, useEffect, useRef, useState } from 'react';

import { noteFilesUndone, toldOfFilesUndone } from '@/shared/lib/agent-undo';
import { giveBack, type MessageBox } from '@/shared/lib/agent-chat/message-box';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import type { UnsentWords } from '../../../model/stray-words';
import type { HeldRequest, SessionState } from '../chat-panel-props';
import { heldRequestStillMeant } from './outgoing-request';

const NONE_IN_BOX: readonly HeldRequest[] = [];
const NONE_BACK: readonly HeldRequest[] = [];

/**
 * A request pressed while the agent starts is kept and goes out once, when it is ready. If it stops
 * being meant it returns to a composer instead: this one's when the connection is stopped or the
 * person opens another chat, and the next tool's when the person switches to another, whose panel is
 * handed it (`handedRequests`).
 *
 * One that is sent is kept too until the conversation has it, for the agent may have to begin anew
 * first, and may fail to; and it comes back where the app ended the agent under it. Then it waits or
 * returns as any other.
 */
export function useHeldRequest({
  runtimeId,
  vaultRoot,
  status,
  connectStopped,
  setBox,
  sendAsPerson,
  setNextStepsDismissed,
  onTypedRequestChange,
  onTypedRequestSettled,
  isBoxElsewhere = false,
  handedRequests,
  dropHandedRequests,
}: {
  runtimeId: string;
  vaultRoot: string | null;
  status: SessionState['status'];
  connectStopped: boolean;
  setBox: (next: (box: MessageBox) => MessageBox) => void;
  sendAsPerson: (text: string, take: () => boolean, giveBack: (to?: 'box') => void) => Promise<boolean>;
  setNextStepsDismissed: (dismissed: boolean) => void;
  onTypedRequestChange?: (held: HeldRequest | null, takeBack?: () => void) => void;
  onTypedRequestSettled?: () => void;
  /** Another chat of the dock has the box, which takes words back once this one has it again. */
  isBoxElsewhere?: boolean;
  handedRequests?: readonly UnsentWords[];
  dropHandedRequests?: (inBox: readonly HeldRequest[]) => void;
}) {
  // A kept panel's composer may be out of sight, so its keeper hands the words back once it shows.
  const kept = onTypedRequestSettled !== undefined;
  const [heldRequest, setHeldRequest] = useState<HeldRequest | null>(null);
  const [goingRequest, setGoing] = useState<HeldRequest | null>(null);
  /** What was sent last did not go, and stands in the box again. */
  const [isBackInBox, setIsBackInBox] = useState(false);
  const [back, setBack] = useState(NONE_BACK);
  const boxIsElsewhere = useLatestRef(isBoxElsewhere);
  const goingRef = useRef<HeldRequest | null>(null);
  const setGoingRequest = useCallback((next: HeldRequest | null) => {
    goingRef.current = next;
    setGoing(next);
  }, []);
  const returnHeldToComposer = useCallback((held: HeldRequest) => {
    setBox((box) => giveBack(box, held.lead, held.request));
  }, [setBox]);
  if (heldRequest && !heldRequestStillMeant(heldRequest, { runtimeId, vaultRoot, connectStopped, status })) {
    setHeldRequest(null);
    if (!kept) returnHeldToComposer(heldRequest);
  }
  if (back.length > 0 && !isBoxElsewhere) {
    setBack(NONE_BACK);
    back.forEach(returnHeldToComposer);
  }
  useEffect(() => {
    onTypedRequestChange?.(heldRequest ?? goingRequest, () => {
      setHeldRequest(null);
      setGoingRequest(null);
    });
  }, [onTypedRequestChange, heldRequest, goingRequest, setGoingRequest]);
  // They leave the list once the box is drawn with them: a panel that goes before that has them there still.
  const [inBox, setInBox] = useState(NONE_IN_BOX);
  const arrived = handedRequests?.filter(({ held }) => !inBox.includes(held));
  if (handedRequests && arrived?.length) {
    setInBox(handedRequests.map(({ held }) => held));
    arrived.forEach(({ held }) => returnHeldToComposer(held));
  }
  useEffect(() => {
    if (inBox.length > 0) dropHandedRequests?.(inBox);
  }, [dropHandedRequests, inBox]);
  const sendRequest = useCallback((request: Pick<HeldRequest, 'text' | 'lead' | 'request' | 'undone'>, isHeld = false) => {
    const going: HeldRequest = { ...request, runtimeId, vaultRoot };
    goingRef.current = going;
    let isTaken = false;
    let isReported = isHeld;
    setNextStepsDismissed(false);
    setIsBackInBox(false);
    const sent = sendAsPerson(going.text, () => {
      if (goingRef.current !== going) return false;
      isTaken = true;
      if (going.undone) toldOfFilesUndone(going.undone);
      if (isReported) onTypedRequestSettled?.();
      setGoingRequest(null);
      return true;
    }, (to) => {
      if (going.undone) noteFilesUndone(going.undone);
      if (to !== 'box') return setHeldRequest(going);
      setIsBackInBox(true);
      if (boxIsElsewhere.current) setBack((before) => [...before, going]);
      else returnHeldToComposer(going);
    });
    if (isHeld) setHeldRequest(null);
    if (isTaken) return;
    isReported = true;
    setGoingRequest(going);
    void sent.finally(() => {
      if (isTaken || goingRef.current !== going) return;
      setGoingRequest(null);
      setHeldRequest(going);
    });
  }, [boxIsElsewhere, onTypedRequestSettled, returnHeldToComposer, runtimeId, sendAsPerson, setGoingRequest, setNextStepsDismissed, vaultRoot]);
  const sendHeldRequest = useCallback((held: HeldRequest) => {
    if (!goingRequest) sendRequest(held, true);
  }, [goingRequest, sendRequest]);
  const returnHeld = useCallback(() => {
    if (!heldRequest) return;
    onTypedRequestSettled?.();
    setHeldRequest(null);
    returnHeldToComposer(heldRequest);
  }, [heldRequest, onTypedRequestSettled, returnHeldToComposer]);
  /** For a request that another one overtakes, or whose conversation is left, wherever the panel stands. */
  const giveUp = useCallback(() => {
    const waiting = heldRequest ?? goingRef.current;
    if (!waiting) return;
    setHeldRequest(null);
    setGoingRequest(null);
    if (!kept) returnHeldToComposer(waiting);
  }, [heldRequest, kept, returnHeldToComposer, setGoingRequest]);
  useEffect(() => {
    const going = goingRef.current;
    if (going && (going.runtimeId !== runtimeId || going.vaultRoot !== vaultRoot)) giveUp();
  }, [giveUp, runtimeId, vaultRoot]);

  return { heldRequest, goingRequest, isBackInBox, setHeldRequest, sendRequest, sendHeldRequest, returnHeld, giveUp };
}
