import { useCallback, useRef, type RefObject } from 'react';

import { rememberTool, type TalkEvent, type TalkTurnCompletion, type TalkTurnStart } from '@/features/agent-talk';
import type { AgentWorkReceipt } from '@/shared/lib/meaning-transition/agent-work-receipt';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import { openingLedger } from '../../../model/opening-ledger';
import { useSayNotSent } from '../../../model/say-not-sent';
import { useMeaningTransitionCapture } from '../../../model/use-meaning-transition-capture';
import type { MeaningTransitionContext, OpeningRequest } from '../chat-panel-props';

interface TurnCaptureOptions {
  runtimeId: string;
  vaultRoot: string | null;
  /** The conversation of a fix stands beside those of the folder, and says nothing of which was last. */
  fixId: string | null;
  sessionEnabled: boolean;
  putAway: boolean;
  requestScopeKey?: string;
  openingRequest?: OpeningRequest | null;
  meaningTransitionContext?: MeaningTransitionContext;
  onWorkReceipt?: (receipt: AgentWorkReceipt) => void;
  onTurnStarted?: (start: TalkTurnStart) => ((completion: TalkTurnCompletion) => void | Promise<void>) | null;
  onOpeningRequestSent?: (nonce: number) => void;
  onTerminalToolObservation?: (event: Extract<TalkEvent, { kind: 'tool' }>) => void;
  /** The mapping run's own observer, set once its driver exists; it answers only for its requests. */
  runTurnStartRef?: RefObject<((start: TalkTurnStart) => ((completion: TalkTurnCompletion) => Promise<void>) | null) | null>;
}

export function useTurnCapture({
  runtimeId,
  vaultRoot,
  fixId,
  sessionEnabled,
  putAway,
  requestScopeKey,
  openingRequest,
  meaningTransitionContext,
  onWorkReceipt,
  onTurnStarted,
  onOpeningRequestSent,
  onTerminalToolObservation,
  runTurnStartRef,
}: TurnCaptureOptions) {
  const meaningTransitions = useMeaningTransitionCapture({ context: meaningTransitionContext, vaultRoot, runtimeId });
  const recordMeaningReceipt = meaningTransitions.recordReceipt;
  const captureWorkReceipt = useCallback((receipt: AgentWorkReceipt) => {
    recordMeaningReceipt(receipt);
    onWorkReceipt?.(receipt);
  }, [recordMeaningReceipt, onWorkReceipt]);
  const openingScopeMismatch = openingRequest?.scopeKey !== undefined && openingRequest.scopeKey !== requestScopeKey;
  const liveOpeningRequest = useLatestRef({ openingRequest, sessionEnabled, openingScopeMismatch, runtimeId, vaultRoot });
  const observedTerminalToolIdsRef = useRef(new Set<string>());
  const emitTerminalTool = useCallback((event: TalkEvent) => {
    if (event.kind !== 'tool' || !['completed', 'failed', 'cancelled'].includes(event.status)
      || observedTerminalToolIdsRef.current.has(event.id)) return;
    observedTerminalToolIdsRef.current.add(event.id);
    onTerminalToolObservation?.(event);
  }, [onTerminalToolObservation]);
  const sayNotSent = useSayNotSent();
  const live = useLatestRef({ putAway, sayNotSent });
  const captureTurnStart = useCallback((turn: TalkTurnStart) => {
    if (fixId === null) rememberTool(vaultRoot, runtimeId);
    const named = openingRequest?.text === turn.text ? openingLedger.nameOf(openingRequest) : turn.text;
    const runCompletion = runTurnStartRef?.current?.(turn) ?? null;
    const completion = onTurnStarted?.(turn) ?? null;
    if (!openingScopeMismatch && openingRequest && !openingRequest.investigation && turn.text === openingRequest.text) onOpeningRequestSent?.(openingRequest.nonce);
    return async (result: TalkTurnCompletion) => {
      if (live.current.putAway && result.stopReason === 'not_started') live.current.sayNotSent(named);
      if (live.current.putAway && result.stopReason === 'not_sent') live.current.sayNotSent(named, 'beside');
      // The last tool and turn end can land in one React batch; drain before history is baselined.
      result.events.forEach(emitTerminalTool);
      await Promise.all([completion?.(result), runCompletion?.(result)]);
    };
  }, [fixId, vaultRoot, runtimeId, onTurnStarted, openingRequest, openingScopeMismatch, onOpeningRequestSent, emitTerminalTool, runTurnStartRef, live]);
  return {
    meaningTransitions,
    captureWorkReceipt,
    openingScopeMismatch,
    liveOpeningRequest,
    observedTerminalToolIdsRef,
    emitTerminalTool,
    captureTurnStart,
  };
}
