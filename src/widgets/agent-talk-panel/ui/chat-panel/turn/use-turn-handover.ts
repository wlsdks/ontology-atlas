import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';

import type { TurnActivity } from '../../turn-activity';
import type { AgentTalkPanelProps, TalkTurnRequest } from '../chat-panel-props';

interface TurnHandoverOptions {
  busy: boolean;
  held: boolean;
  readOnly: boolean;
  outlives: boolean;
  /** A permission card stands open: the turn waits for the person. */
  waiting: boolean;
  stopping: boolean;
  request: TalkTurnRequest | null;
  activity: () => TurnActivity | null;
  asking: boolean;
  stop: () => void;
  onTurnWorkChange?: AgentTalkPanelProps['onTurnWorkChange'];
  onTurnStopChange?: AgentTalkPanelProps['onTurnStopChange'];
  onBusyChange?: AgentTalkPanelProps['onBusyChange'];
}

/**
 * Hands the running turn to whoever keeps it while the panel may be parked: whether it is held and
 * read-only (the keeper), its facts and its Stop (the run's card). The composer presses that Stop too.
 */
export function useTurnHandover({
  busy, held, readOnly, outlives, waiting, stopping, request, activity, asking, stop, onTurnWorkChange, onTurnStopChange, onBusyChange,
}: TurnHandoverOptions) {
  const stopRef = useRef(stop);
  useLayoutEffect(() => {
    stopRef.current = stop;
  });
  const stopTurn = useCallback(() => stopRef.current(), []);
  // Before the passive effects, where a request that waited is sent: told after it, this end would pass for that turn's.
  useLayoutEffect(() => {
    onBusyChange?.(held, held && readOnly, held && outlives, held ? stopTurn : null, held && waiting, held && stopping);
  }, [held, readOnly, outlives, waiting, stopping, onBusyChange, stopTurn]);

  const now = onTurnWorkChange && busy ? activity() : null;
  const kind = now?.kind ?? null;
  const labelKind = now?.label?.kind ?? null;
  const labelText = now?.label?.text ?? null;
  const target = now?.target ?? null;
  const buildStep = now?.buildStep;
  const requestAction = asking ? request?.action ?? null : null;
  const requestTarget = asking ? request?.target ?? null : null;
  const waitKey = asking ? request?.waitKey ?? null : null;
  useEffect(() => {
    if (!onTurnWorkChange) return;
    onTurnWorkChange(kind === null ? null : {
      kind,
      label: labelKind === null ? null : { kind: labelKind, text: labelText ?? '' },
      target,
      asking,
      request: requestAction === null ? null : { action: requestAction, target: requestTarget, waitKey },
      stopping,
      ...(buildStep === undefined ? {} : { buildStep }),
    });
  }, [onTurnWorkChange, asking, kind, labelKind, labelText, target, requestAction, requestTarget, waitKey, stopping, buildStep]);
  useEffect(() => () => onTurnWorkChange?.(null), [onTurnWorkChange]);

  useEffect(() => {
    if (!onTurnStopChange) return;
    onTurnStopChange(busy ? stopTurn : null);
    return () => onTurnStopChange(null);
  }, [busy, onTurnStopChange, stopTurn]);
  return stopTurn;
}
