import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';

import type { HeldRequest, OpeningRequest, SessionState } from '../chat-panel-props';

interface OpeningRequestOptions {
  openingRequest?: OpeningRequest | null;
  openingScopeMismatch: boolean;
  runtimeId: string;
  vaultRoot: string | null;
  liveOpeningRequest: RefObject<{
    openingRequest?: OpeningRequest | null;
    sessionEnabled: boolean;
    openingScopeMismatch: boolean;
    runtimeId: string;
    vaultRoot: string | null;
  }>;
  status: SessionState['status'];
  resting: SessionState['resting'];
  pending: SessionState['pending'];
  send: SessionState['send'];
  sendInvestigation: SessionState['sendInvestigation'];
  reopen: SessionState['reopen'];
  /** Every request a door sends to this conversation is one Atlas wrote. */
  appWritten: boolean;
  connectStoppedRef: RefObject<boolean>;
  markConnectStopped: (stopped: boolean) => void;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>;
  onOpeningRequestSent?: (nonce: number) => void;
  onOpeningRequestRejected?: (nonce: number) => void;
  onOpeningRequestUnsent?: (nonce: number) => void;
  onOpeningRequestStuck?: (nonce: number | null) => void;
  /** Another conversation holds the folder: nothing is sent and no agent starts until it lets go. */
  folderHeld: boolean;
  heldRequest: HeldRequest | null;
  sendHeldRequest: (held: HeldRequest) => void;
  onOpeningTakesTurn: () => void;
}

/**
 * Requests waiting for the session: an opening request a button started, and one the person pressed
 * while the agent, or the folder, could not take it. The opening request goes first, once the session
 * is ready. An agent at rest without its program starts again for either.
 */
export function useOpeningRequest({
  openingRequest,
  openingScopeMismatch,
  runtimeId,
  vaultRoot,
  liveOpeningRequest,
  status,
  resting,
  pending,
  send,
  sendInvestigation,
  reopen,
  appWritten,
  connectStoppedRef,
  markConnectStopped,
  setHistoryOpen,
  onOpeningRequestSent,
  onOpeningRequestRejected,
  onOpeningRequestUnsent,
  onOpeningRequestStuck,
  folderHeld,
  heldRequest,
  sendHeldRequest,
  onOpeningTakesTurn,
}: OpeningRequestOptions) {
  // A ref, not state: state would re-run the send effect on the render the send causes.
  const sentOpeningNonceRef = useRef<number | null>(null);
  // What the stage reads; it trails the ref by the send, which only a starting stage looks at.
  const [sentOpeningNonce, setSentOpeningNonce] = useState<number | null>(null);
  const restartedOpeningNonceRef = useRef<number | null>(null);
  /** A second start refused at once goes from error to error, which no change of `status` tells. */
  const [restartsOver, setRestartsOver] = useState(0);
  const openingNonce = openingRequest?.nonce ?? null;
  const openingText = openingRequest?.text ?? null;
  const openingShown = openingRequest?.shown;
  const openingInvestigation = openingRequest?.investigation;
  useEffect(() => {
    if (folderHeld) return;
    const sendHeldWhenReady = () => {
      if (!heldRequest) return;
      if (resting) void reopen();
      else if (status === 'ready' && pending === null) sendHeldRequest(heldRequest);
    };
    if (openingNonce === null || !openingText || sentOpeningNonceRef.current === openingNonce) {
      sendHeldWhenReady();
      return;
    }
    if (openingInvestigation && (openingScopeMismatch || openingInvestigation.runtimeId !== runtimeId || status === 'thinking' || pending !== null)) {
      sentOpeningNonceRef.current = openingNonce;
      onOpeningRequestRejected?.(openingNonce);
      sendHeldWhenReady();
      return;
    }
    if (openingScopeMismatch) {
      sendHeldWhenReady();
      return;
    }

    if (
      (status === 'error' || status === 'exited' || connectStoppedRef.current) &&
      sentOpeningNonceRef.current !== openingNonce &&
      restartedOpeningNonceRef.current !== openingNonce
    ) {
      restartedOpeningNonceRef.current = openingNonce;
      setHistoryOpen(false);
      markConnectStopped(false);
      void reopen().finally(() => setRestartsOver((over) => over + 1));
      return;
    }
    if (resting) {
      void reopen();
      return;
    }
    const stuck = status === 'error' || status === 'exited' || connectStoppedRef.current;
    onOpeningRequestStuck?.(stuck ? openingNonce : null);
    if (status !== 'ready') return;
    sentOpeningNonceRef.current = openingNonce;
    if (heldRequest) onOpeningTakesTurn();
    if (openingInvestigation) {
      const requestCurrent=()=>{
        const current=liveOpeningRequest.current;
        return current.sessionEnabled&&!current.openingScopeMismatch
          &&current.runtimeId===runtimeId&&current.vaultRoot===vaultRoot
          &&current.openingRequest?.nonce===openingNonce&&current.openingRequest.text===openingText;
      };
      const guard={...openingInvestigation,revalidate:async()=>requestCurrent()
        &&await openingInvestigation.revalidate()&&requestCurrent()};
      void sendInvestigation(openingText, guard, openingShown).then(sent => {
        setSentOpeningNonce(openingNonce);
        if (sent) onOpeningRequestSent?.(openingNonce);
        else onOpeningRequestRejected?.(openingNonce);
      });
    } else void send(openingText, openingShown, appWritten ? 'app' : undefined).then((sent) => {
      setSentOpeningNonce(openingNonce);
      if (!sent) onOpeningRequestUnsent?.(openingNonce);
    });
  }, [openingNonce, openingText, openingShown, openingInvestigation, openingScopeMismatch, runtimeId, vaultRoot, liveOpeningRequest, status, restartsOver, resting, pending, send, sendInvestigation, reopen, appWritten, markConnectStopped, onOpeningRequestSent, onOpeningRequestRejected, onOpeningRequestUnsent, onOpeningRequestStuck, connectStoppedRef, setHistoryOpen, folderHeld, heldRequest, sendHeldRequest, onOpeningTakesTurn]);

  const openingWaiting = openingNonce !== null && Boolean(openingText) && !openingScopeMismatch
    && sentOpeningNonce !== openingNonce
    && (!openingInvestigation || openingInvestigation.runtimeId === runtimeId);
  return { restartedOpeningNonceRef, openingNonce, openingWaiting };
}
