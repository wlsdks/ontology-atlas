import type { Dispatch, RefObject, SetStateAction } from 'react';

import type { UsageReport } from '@/entities/agent-usage';
import type { AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';

import type { AcpPermissionRequest } from '../permissions/permission-request';
import { applyCurrentMode, modeToldBy, type AcpSessionChoices } from '../session-choices/acp-session-choices';
import { nextEventId, type AcpEvent } from '../conversation/acp-events';
import { readReportedPlan, type ReportedPlan } from '../investigation/reported-plan';
import { readSlashCommands, type AcpSlashCommand } from '../session-choices/slash-commands';
import type { ActiveTurn } from '../turns/acp-turn';
import type { AllowedCalls } from '../turns/allowed-calls';
import { endedReceipt, terminalMatchesWriter } from '../work-receipts/work-receipt';
import { isToldUpdate, type SessionReplay } from './session-replay';
import { toolRowOf, withToolUpdate } from './tool-row';
import { readUsageUpdate } from './usage-update';

const TERMINAL_TOOL_STATES = new Set(['completed', 'failed', 'cancelled']);

export interface SessionUpdateTargets {
  sessionIdRef: RefObject<string | null>;
  /** The history of a loaded conversation, until its first turn here begins. */
  replayRef: RefObject<SessionReplay | null>;
  activeTurnRef: RefObject<ActiveTurn | null>;
  onToolSettledRef: RefObject<((toolCallId: string, status: string) => void) | undefined>;
  approvedOntologyWriteRef: RefObject<AcpPermissionRequest | null>;
  approvedReceiptsRef: RefObject<Map<string, { toolCallId: string | null; receipt: AcpWorkReceipt }>>;
  allowedCallsRef: RefObject<AllowedCalls>;
  setLastTurnUpdateAt: (at: number | null) => void;
  setReportedPlan: Dispatch<SetStateAction<ReportedPlan | null>>;
  setSlashCommands: Dispatch<SetStateAction<AcpSlashCommand[]>>;
  setChoices: (value: AcpSessionChoices | ((current: AcpSessionChoices) => AcpSessionChoices)) => void;
  choicesRef: RefObject<AcpSessionChoices>;
  /** The agent told that the conversation went from one mode to another; also for a move that was asked for. */
  onModeMoved: (from: string | null, modeId: string) => void;
  push: (event: AcpEvent) => void;
  /** A chunk of streamed text, which is drawn together with those that follow it. */
  pushText: (event: AcpEvent) => void;
  updateEvents: (update: (previous: AcpEvent[]) => AcpEvent[]) => void;
  emitWorkReceipt: (receipt: AcpWorkReceipt) => void;
  setApprovedOntologyWriteTracked: (request: AcpPermissionRequest | null) => void;
  reportUsage: (report: UsageReport) => void;
}

/** Changes only what the update reports; a tool row appears only after the agent really called that tool, and an allowed ontology write's receipt closes on its terminal update. */
export function applySessionUpdate(
  update: Record<string, unknown>,
  updateContext: { sessionId: string | null },
  targets: SessionUpdateTargets,
): void {
  const {
    sessionIdRef,
    replayRef,
    activeTurnRef,
    onToolSettledRef,
    approvedOntologyWriteRef,
    approvedReceiptsRef,
    allowedCallsRef,
    setLastTurnUpdateAt,
    setReportedPlan,
    setSlashCommands,
    setChoices,
    choicesRef,
    onModeMoved,
    push,
    pushText,
    updateEvents,
    emitWorkReceipt,
    setApprovedOntologyWriteTracked,
    reportUsage,
  } = targets;
  if (!updateContext.sessionId) return;
  if (activeTurnRef.current) replayRef.current = null;
  const replay = replayRef.current;
  if (replay?.sessionId === updateContext.sessionId) {
    // The answer to `session/load` names the conversation and carries its mode, so its history comes
    // under an id that is not open yet.
    if (replay.loading) {
      if (update.sessionUpdate === 'available_commands_update') setSlashCommands(readSlashCommands(update));
      else replay.tell(replay.rows, update);
      return;
    }
    if (isToldUpdate(update.sessionUpdate)) {
      updateEvents((previous) => {
        const rows = previous.slice();
        return replay.tell(rows, update) ? rows : previous;
      });
      return;
    }
  }
  // Another conversation's late update must not close this one's receipts.
  if (updateContext.sessionId !== sessionIdRef.current) return;
  const kind = typeof update.sessionUpdate === 'string' ? update.sessionUpdate : '';
  const content = update.content as { text?: unknown } | undefined;
  const text = typeof content?.text === 'string' ? content.text : '';
  if (kind === 'agent_message_chunk' && text) {
    pushText({ kind: 'agent', id: nextEventId(), text });
    return;
  }
  if (kind === 'agent_thought_chunk' && text) {
    pushText({ kind: 'thought', id: nextEventId(), text });
    return;
  }
  setLastTurnUpdateAt(Date.now());
  if(kind==='plan') {
    if(activeTurnRef.current)setReportedPlan(previous=>readReportedPlan(previous,update.entries));
    return;
  }

  if (kind === 'usage_update') {
    const usage = readUsageUpdate(update, updateContext.sessionId);
    if (usage) reportUsage(usage);
    return;
  }
  if (kind === 'available_commands_update') {
    setSlashCommands(readSlashCommands(update));
    return;
  }
  if (kind === 'current_mode_update' || kind === 'config_option_update') {
    // Options come again whenever one of them changes, so only another mode is a move.
    const modeId = modeToldBy(update, choicesRef.current);
    const from = choicesRef.current.currentModeId;
    if (modeId === null || modeId === from) return;
    setChoices((previous) => applyCurrentMode(previous, modeId));
    onModeMoved(from, modeId);
    return;
  }
  const evidence = Boolean(activeTurnRef.current?.observer);
  if (kind === 'tool_call') {
    push(toolRowOf(update, evidence));
    if (typeof update.toolCallId === 'string' && typeof update.status === 'string' && TERMINAL_TOOL_STATES.has(update.status)) {
      onToolSettledRef.current?.(update.toolCallId, update.status);
    }
    return;
  }
  if (kind === 'tool_call_update') {
    const id = typeof update.toolCallId === 'string' ? update.toolCallId : null;
    const nextStatus = typeof update.status === 'string' ? update.status : null;
    if (!id) return;
    // An agent reports the call a Stop cut off as failed, also one that wrote its file, and may do so
    // after the turn's answer; the person who stopped it did not see it fail.
    const cutOff = nextStatus === 'failed'
      && (activeTurnRef.current?.cancelRequested === true || allowedCallsRef.current.get(id)?.isCutOff === true);
    const shownUpdate = cutOff ? { ...update, status: 'cancelled' } : update;
    updateEvents((previous) =>
      previous.map((event) => (event.kind === 'tool' && event.id === id ? withToolUpdate(event, shownUpdate, evidence) : event)),
    );
    if (!nextStatus || !TERMINAL_TOOL_STATES.has(nextStatus)) return;
    onToolSettledRef.current?.(id, nextStatus);
    allowedCallsRef.current.delete(id);
    const approvedReceipt = [...approvedReceiptsRef.current.values()]
      .find((entry) => entry.toolCallId === id) ?? null;
    const trackedWrite = approvedOntologyWriteRef.current?.toolCallId === id;
    if (approvedReceipt || trackedWrite) {
      const receiptMatches = approvedReceipt?.toolCallId === id;
      const originMatches = !approvedReceipt?.receipt.origin
        || approvedReceipt.receipt.origin.sessionId === updateContext.sessionId;
      const writerMatches = !approvedReceipt?.receipt.writerCorrelation
        || terminalMatchesWriter(update, approvedReceipt.receipt);
      if (approvedReceipt && receiptMatches && originMatches && writerMatches) {
        const isFailed = nextStatus === 'failed' && !cutOff;
        emitWorkReceipt(endedReceipt(approvedReceipt.receipt, nextStatus === 'completed' ? 'completed' : isFailed ? 'failed' : 'cancelled'));
        approvedReceiptsRef.current.delete(approvedReceipt.receipt.id);
      }
      // Legacy receipts have no explicit origin or correlation; the same live session and tool id still
      // close the UI state, but stay unverified.
      if (trackedWrite && (!approvedReceipt || (receiptMatches && originMatches && writerMatches))) {
        setApprovedOntologyWriteTracked(null);
      }
    }
  }
}
