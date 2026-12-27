import { useEffect, useMemo, useRef, type RefObject } from 'react';

import {
  deriveTalkMapIntent,
  deriveTalkTurnActivity,
  deriveTalkTurnToolActivity,
  type TalkEvent,
  type TalkMapIntent,
  type TalkTurnActivity,
  type TalkTurnToolActivity,
} from '@/features/agent-talk';

import { EMPTY_KNOWN_SLUGS } from '../empty-known-names';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

import type { TalkSessionTold, SessionState } from '../chat-panel-props';

interface TurnReportsOptions {
  status: SessionState['status'];
  events: SessionState['events'];
  pending: SessionState['pending'];
  sessionId: SessionState['sessionId'];
  error: SessionState['error'];
  knownSlugs?: ReadonlySet<string>;
  observedTerminalToolIdsRef: RefObject<Set<string>>;
  emitTerminalTool: (event: TalkEvent) => void;
  onTurnActivityChange?: (activity: TalkTurnActivity | null) => void;
  onTurnToolActivityChange?: (activity: TalkTurnToolActivity | null) => void;
  onSessionTold?: (told: TalkSessionTold | null) => void;
  onMapIntent?: (intent: TalkMapIntent) => void;
}

export function useTurnReports({
  status,
  events,
  pending,
  sessionId,
  error,
  knownSlugs,
  observedTerminalToolIdsRef,
  emitTerminalTool,
  onTurnActivityChange,
  onTurnToolActivityChange,
  onSessionTold,
  onMapIntent,
}: TurnReportsOptions) {
  const tell = useLatestRef(onSessionTold);
  useEffect(() => {
    tell.current?.({ status, events, pending, sessionId, error });
  }, [tell, status, events, pending, sessionId, error]);
  useEffect(() => () => tell.current?.(null), [tell]);
  const turnActivity = useMemo(
    () => deriveTalkTurnActivity(status, events, pending, knownSlugs ?? EMPTY_KNOWN_SLUGS),
    [status, events, pending, knownSlugs],
  );
  const turnState = turnActivity?.state ?? null;
  const turnSummary = turnActivity?.summary ?? null;
  const turnOntologySlug = turnActivity?.ontologySlug ?? null;
  const turnToolName = turnActivity?.toolName ?? null;
  useEffect(() => {
    onTurnActivityChange?.(
      turnState
        ? {
            state: turnState,
            summary: turnSummary,
            ontologySlug: turnOntologySlug,
            toolName: turnToolName,
          }
        : null,
    );
  }, [turnState, turnSummary, turnOntologySlug, turnToolName, onTurnActivityChange]);
  useEffect(
    () => () => {
      onTurnActivityChange?.(null);
    },
    [onTurnActivityChange],
  );
  const turnToolActivity = useMemo(
    () => deriveTalkTurnToolActivity(status, events, pending),
    [status, events, pending],
  );
  const turnToolId = turnToolActivity?.id ?? null;
  const turnToolTitle = turnToolActivity?.title ?? null;
  const turnToolKind = turnToolActivity?.toolKind ?? null;
  const turnToolStatus = turnToolActivity?.status ?? null;
  const turnToolInput = turnToolActivity?.rawInput ?? null;
  const turnToolPendingPermission = turnToolActivity?.pendingPermission ?? false;
  useEffect(() => {
    onTurnToolActivityChange?.(
      turnToolId
        ? {
            id: turnToolId,
            title: turnToolTitle,
            toolKind: turnToolKind,
            status: turnToolStatus ?? "unknown",
            rawInput: turnToolInput,
            pendingPermission: turnToolPendingPermission,
          }
        : null,
    );
  }, [
    onTurnToolActivityChange,
    turnToolId,
    turnToolInput,
    turnToolKind,
    turnToolPendingPermission,
    turnToolStatus,
    turnToolTitle,
  ]);
  useEffect(
    () => () => {
      onTurnToolActivityChange?.(null);
    },
    [onTurnToolActivityChange],
  );

  useEffect(() => {
    if (events.length === 0) {
      observedTerminalToolIdsRef.current.clear();
      return;
    }
    const terminalTools = events.filter(
      (event): event is Extract<TalkEvent, { kind: 'tool' }> =>
        event.kind === 'tool' && ['completed', 'failed', 'cancelled'].includes(event.status),
    );
    if (status !== 'thinking') {
      terminalTools.forEach((event) => observedTerminalToolIdsRef.current.add(event.id));
      return;
    }
    terminalTools.forEach(emitTerminalTool);
  }, [events, emitTerminalTool, status, observedTerminalToolIdsRef]);
  const mapIntent = useMemo(
    () => deriveTalkMapIntent(events, knownSlugs ?? EMPTY_KNOWN_SLUGS),
    [events, knownSlugs],
  );
  const emittedMapIntentRef = useRef<string | null>(null);
  useEffect(() => {
    if (!mapIntent) return;
    const key = `${mapIntent.kind}:${mapIntent.toolCallId}`;
    if (emittedMapIntentRef.current === key) return;
    emittedMapIntentRef.current = key;
    onMapIntent?.(mapIntent);
  }, [mapIntent, onMapIntent]);
}
