import type { Dispatch, RefObject, SetStateAction } from 'react';

import { isTrackedByUndo, isUndoReady } from '@/shared/lib/agent-undo';
import type { AcpWorkDecision, AcpWorkReceipt } from '@/shared/lib/meaning-transition/acp-work-receipt';

import type { AcpSessionChoices } from '../session-choices/acp-session-choices';
import type { AcpPermissionRequest } from './permission-request';
import { nextEventId, type AcpEvent, type AcpSessionStatus } from '../conversation/acp-events';
import { hasVaultMcpServer, VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import { modeCopyKey } from '../session-choices/mode-copy';
import type { TaskBaselineCaptureResult } from '../tauri-task-baseline';
import { readToolConceptArgument } from '../tool-calls/tool-targets';
import type { AcpTurnStart, ActiveTurn } from '../turns/acp-turn';
import { workReceipt } from '../work-receipts/work-receipt';
import { isCodeFolderLookup } from './code-folder-read';
import { fixWorktreeEdit } from './fix-worktree-edit';
import { organizationWriteDecision, type OrganizationWriteDecision, type OrganizationWriteJudge } from './organization-write-judge';
import { REMOVALS_PER_TURN_WITHOUT_CARD, standingApproval } from './standing-approval';
import { deadline, holdFor, type CancelDelay } from '@/shared/lib/scheduling/delays';

export interface PendingPermission {
  request: AcpPermissionRequest;
  origin?: {
    sessionGeneration: number;
    turn: Pick<AcpTurnStart, 'sessionId' | 'vaultRoot' | 'userEventId' | 'text'> | null;
    task: { outcome: string; nonGoals: null; structure: 'unstructured' } | null;
    taskBaseline: TaskBaselineCaptureResult | null;
  };
  /**
   * Set when this removal would pass the turn's budget: the concept files the turn removed without a
   * card, then this one. `allowRest` answers allow_once and lets the turn's later removals pass too.
   */
  removals?: { slugs: readonly string[]; allowRest: () => void };
  /** Passes the user's choice back to the agent. `null` is a rejection. */
  resolve: (optionId: string | null) => void;
}

/**
 * A note allows without a card, `{ reject }` refuses, `{ ask }` keeps the card even where the write
 * would apply without one, and null leaves the request to the write rules.
 */
export type AcpAutoDecision = string | { reject: string } | { ask: true } | null;

export function isPromise<Value>(value: Value | Promise<Value>): value is Promise<Value> {
  return typeof (value as Promise<Value> | null)?.then === 'function';
}

function deepFreeze<Value>(value: Value): Value {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Capture a queued permission before another request can delay its presentation. */
export function snapshotPermissionRequest(request: AcpPermissionRequest): AcpPermissionRequest {
  return deepFreeze(structuredClone(request));
}

export interface PermissionAskSession {
  runtimeId: string;
  vaultRoot: string | null;
  mcpServers: unknown[] | undefined;
  approvalSettleMs: number;
  generationRef: RefObject<number>;
  statusRef: RefObject<AcpSessionStatus>;
  activeTurnRef: RefObject<ActiveTurn | null>;
  sessionIdRef: RefObject<string | null>;
  latestUserRequestRef: RefObject<string | null>;
  choicesRef: RefObject<AcpSessionChoices>;
  autoDecideRef: RefObject<((request: AcpPermissionRequest) => AcpAutoDecision | Promise<AcpAutoDecision>) | undefined>;
  /**
   * Judges every write to the vault's `organization/` folder before the caller's own rule, in every
   * session. Absent (a browser without the desktop bridge), such a write asks.
   */
  organizationJudge: OrganizationWriteJudge | null;
  approvedReceiptsRef: RefObject<Map<string, { toolCallId: string | null; receipt: AcpWorkReceipt }>>;
  pendingResolverRef: RefObject<((optionId: string | null) => void) | null>;
  permissionDecisionTimerRef: RefObject<CancelDelay | null>;
  openAsksRef: RefObject<number>;
  askChainRef: RefObject<Promise<unknown>>;
  setPending: Dispatch<SetStateAction<PendingPermission | null>>;
  /** Whether writes may apply without a card for this caller right now; undo readiness is checked apart. */
  writesWithoutCardNow: () => boolean;
  emitWorkReceipt: (receipt: AcpWorkReceipt) => void;
  push: (event: AcpEvent) => void;
  setApprovedOntologyWriteTracked: (request: AcpPermissionRequest | null) => void;
  /**
   * In a fix session, the one Rust check before an allowed shell command of the agent's own reaches
   * it (`acpFixShellCheck`): null when the fix may still run anything, otherwise why not. Its
   * presence marks the fix session, which offers no allow_always.
   */
  fixShellCheck?: (() => Promise<string | null>) | null;
}

/** How long the fix check may take before the command is refused anyway. */
export const FIX_SHELL_CHECK_MS = 10_000;

/** Creates the promise that waits until the screen answers. Concurrent asks queue up. */
export function askPermission(asked: AcpPermissionRequest, session: PermissionAskSession): Promise<string | null> {
  const {
    runtimeId,
    vaultRoot,
    mcpServers,
    approvalSettleMs,
    generationRef,
    statusRef,
    activeTurnRef,
    sessionIdRef,
    latestUserRequestRef,
    choicesRef,
    autoDecideRef,
    organizationJudge,
    approvedReceiptsRef,
    pendingResolverRef,
    permissionDecisionTimerRef,
    openAsksRef,
    askChainRef,
    setPending,
    writesWithoutCardNow,
    emitWorkReceipt,
    push,
    setApprovedOntologyWriteTracked,
    fixShellCheck = null,
  } = session;
  // A standing yes in a fix session would let the agent's later commands run without asking, so
  // past `fixShellCheck` too: only allow_once is offered there.
  const request = snapshotPermissionRequest(fixShellCheck
    ? { ...asked, options: asked.options.filter((option) => option.kind !== 'allow_always') }
    : asked);
  const generation = generationRef.current;
  // A request that arrived while every write asked still shows its card after the switch.
  const withoutCardAtArrival = writesWithoutCardNow() && activeTurnRef.current?.investigation !== true;
  const readOnlyTurn = activeTurnRef.current?.readOnly === true;
  const arrivalTurn = activeTurnRef.current;
  const activeStart = arrivalTurn?.start ?? null;
  const origin = {
    sessionGeneration: generation,
    turn: activeStart
      ? { sessionId: activeStart.sessionId, vaultRoot: activeStart.vaultRoot, userEventId: activeStart.userEventId, text: activeStart.text }
      : null,
    task: activeStart
      ? { outcome: activeStart.text, nonGoals: null, structure: 'unstructured' as const }
      : null,
    taskBaseline: activeTurnRef.current?.taskBaseline ?? null,
  };
  const recordOntologyWrite = (decision: AcpWorkDecision, appliedWithoutReview: boolean) => {
    const receipt = workReceipt({
      request,
      sessionId: sessionIdRef.current,
      runtimeId,
      userRequest: latestUserRequestRef.current,
      origin,
      decision,
      result: decision === 'allowed' ? 'pending' : 'not-run',
      at: new Date().toISOString(),
      appliedWithoutReview,
    });
    emitWorkReceipt(receipt);
    if (decision === 'allowed') {
      approvedReceiptsRef.current.set(receipt.id, { toolCallId: request.toolCallId, receipt });
    }
  };
  // A question that waited in the queue may outlive its session or its turn, and one after Stop is
  // refused: answered-by-nobody beats presenting a card, or applying a standing choice, for a
  // conversation that is stopping or dead or a turn that has ended.
  const closed = () => generationRef.current !== generation || statusRef.current === 'exited'
    || activeTurnRef.current?.stopping === true || activeTurnRef.current?.cancelRequested === true
    || (arrivalTurn !== null && activeTurnRef.current !== arrivalTurn);
  const present = async (): Promise<string | null> => {
    if (closed()) return null;
    if (request.reviewKind === 'ontology-write' && (
      !origin.turn
      || request.requestId == null
      || request.sessionId !== origin.turn.sessionId
      || origin.turn.vaultRoot !== vaultRoot
    )) {
      return null;
    }
    // Only the turn the request arrived in may carry a standing choice, and only while it lasts.
    // Atlas's own judge of organization documents comes first and no caller can pass over it. A
    // refusal or an ask stands; a fit only says nothing in the text is beyond correction, so the
    // write then goes the way of any other vault Markdown write, by the setting and the undo store.
    let verdict: OrganizationWriteDecision = null;
    // A command Atlas's sandbox would not run is the person's alone: no judge or caller rule answers it.
    const standingRules = origin.turn !== null && request.cardRequired !== true;
    if (standingRules) {
      try {
        verdict = await organizationWriteDecision(request, vaultRoot, organizationJudge);
      } catch {
        verdict = { ask: true };
      }
    }
    const organizationFits = verdict !== null && 'fits' in verdict ? verdict.fits : null;
    let decided: AcpAutoDecision = verdict !== null && !('fits' in verdict) ? verdict : null;
    if (standingRules && decided === null) {
      try {
        const decision = autoDecideRef.current?.(request) ?? null;
        decided = isPromise(decision) ? await decision : decision;
      } catch {
        decided = null;
      }
      // A screen's rule may still refuse or ask for a fitting document, never allow it unasked.
      if (organizationFits !== null && typeof decided === 'string') decided = null;
    }
    // A file edit applies unasked only where the undo store copies it, by the store's own walk rules.
    const editedPath = decided === null && withoutCardAtArrival && request.reviewKind === 'permission'
      && request.toolKind === 'edit' && request.pathVerdict !== 'allow-inside-fix-worktree' ? request.filePath : null;
    const tracked = editedPath && vaultRoot ? await isTrackedByUndo(vaultRoot, [editedPath]) : true;
    if (closed()) return null;
    return checkFixShell(await presentDecided(decided, tracked, organizationFits));
  };
  // The agent's own shell command in a fix session runs outside Atlas's sandbox, so whoever allowed it,
  // the fix is checked once more first; a refusal, an error or no answer in time refuses the command.
  const checkFixShell = async (optionId: string | null): Promise<string | null> => {
    const allowed = request.options.find((option) => option.optionId === optionId)?.kind;
    if (!fixShellCheck || request.toolKind !== 'execute' || request.fixCommand === true
      || (allowed !== 'allow_once' && allowed !== 'allow_always')) {
      return optionId;
    }
    let stopWaiting: CancelDelay = () => undefined;
    const late = new Promise<string>((resolve) => {
      stopWaiting = deadline(() => resolve('fix-check-timeout'), FIX_SHELL_CHECK_MS);
    });
    const refusal = await Promise.race([fixShellCheck().catch(() => 'fix-check-failed'), late]);
    stopWaiting();
    if (refusal === null) return optionId;
    push({ kind: 'notice', id: nextEventId(), text: 'fix-untrusted', detail: refusal });
    return request.options.find((option) => option.kind === 'reject_once')?.optionId ?? null;
  };
  const presentDecided = (decided: AcpAutoDecision, tracked: boolean, organizationFits: string | null) => new Promise<string | null>((resolve) => {
    if (decided !== null && typeof decided === 'object' && 'reject' in decided) {
      push({ kind: 'notice', id: nextEventId(), text: 'auto-refused', detail: decided.reject });
      resolve(null);
      return;
    }
    const note = typeof decided === 'string' && request.reviewKind === 'permission' && origin.turn && !readOnlyTurn ? decided : null;
    const allow = note !== null ? request.options.find((option) => option.kind === 'allow_once') : undefined;
    if (note !== null && allow) {
      push({ kind: 'notice', id: nextEventId(), text: 'auto-allowed', detail: note });
      resolve(allow.optionId);
      return;
    }
    // After the surface's own rule, so a round that refuses outside paths still refuses this one.
    const codeFolderAllow = decided === null && origin.turn
      && isCodeFolderLookup(request, hasVaultMcpServer(mcpServers) ? VAULT_MCP_SERVER_NAME : null)
      ? request.options.find((option) => option.kind === 'allow_once')
      : undefined;
    if (codeFolderAllow) {
      resolve(codeFolderAllow.optionId);
      return;
    }
    const planMode = modeCopyKey(choicesRef.current.currentModeId) === 'plan';
    // In a fix's own worktree an edit applies without a card under the same setting as vault writes;
    // deleting the worktree undoes it, so it waits for no restore point.
    const fixEdit = decided === null && origin.turn && !readOnlyTurn && withoutCardAtArrival
      && writesWithoutCardNow() && !planMode ? fixWorktreeEdit(request) : null;
    const fixAllow = fixEdit !== null ? request.options.find((option) => option.kind === 'allow_once') : undefined;
    if (fixEdit !== null && fixAllow) {
      push({ kind: 'notice', id: nextEventId(), text: 'applied-without-review', detail: fixEdit });
      resolve(fixAllow.optionId);
      return;
    }
    // A fix's own command runs unasked in Atlas's sandbox (network closed, writes kept to the fix) under
    // the same setting; Ask before every write still asks.
    const fixRun = decided === null && origin.turn && !readOnlyTurn && withoutCardAtArrival
      && writesWithoutCardNow() && !planMode && request.fixCommand === true && request.reviewKind === 'permission'
      ? request.options.find((option) => option.kind === 'allow_once')
      : undefined;
    if (fixRun) {
      resolve(fixRun.optionId);
      return;
    }
    // Only a turn the person sent applies writes without a card; a plan-mode turn runs nothing to apply.
    const withoutCard = decided === null && origin.turn && !readOnlyTurn && tracked
      ? standingApproval(request, {
          enabled: withoutCardAtArrival && writesWithoutCardNow() && !planMode,
          vaultRoot,
          vaultMcpServerName: hasVaultMcpServer(mcpServers) ? VAULT_MCP_SERVER_NAME : null,
          organizationFits,
        })
      : null;
    // Without a restore point a write applied unasked could not be taken back, so the turn asks and says why once.
    const undoMissing = withoutCard !== null && origin.turn !== null && !isUndoReady(origin.turn.sessionId);
    if (undoMissing && arrivalTurn && !arrivalTurn.undoNoticeShown) {
      arrivalTurn.undoNoticeShown = true;
      push({ kind: 'notice', id: nextEventId(), text: 'undo-not-ready' });
    }
    const overBudget = withoutCard?.removes != null && arrivalTurn !== null && !arrivalTurn.removalsAllowed
      && arrivalTurn.removedConcepts.length >= REMOVALS_PER_TURN_WITHOUT_CARD;
    if (withoutCard && !undoMissing && !overBudget) {
      if (withoutCard.removes !== null) arrivalTurn?.removedConcepts.push(withoutCard.removes);
      const concept = request.reviewKind === 'ontology-write' ? readToolConceptArgument(request.rawInput) : null;
      push({ kind: 'notice', id: nextEventId(), text: 'applied-without-review', detail: withoutCard.target, ...(concept ? { concept } : {}) });
      if (request.reviewKind === 'ontology-write') {
        recordOntologyWrite('allowed', true);
        setApprovedOntologyWriteTracked(request);
      }
      resolve(withoutCard.optionId);
      return;
    }
    const removing = overBudget && !undoMissing && withoutCard?.removes != null && arrivalTurn
      ? { turn: arrivalTurn, slug: withoutCard.removes }
      : null;
    const answer = (optionId: string | null) => {
      const selectedKind = request.options.find((option) => option.optionId === optionId)?.kind;
      const ontologyWrite = request.reviewKind === 'ontology-write' && Boolean(request.toolName);
      if (ontologyWrite) recordOntologyWrite(selectedKind === 'allow_once' ? 'allowed' : 'rejected', false);
      if (removing && selectedKind === 'allow_once') removing.turn.removedConcepts.push(removing.slug);
      const settlesBeforeWrite =
        request.reviewKind === 'ontology-write' &&
        selectedKind === 'allow_once' &&
        approvalSettleMs > 0;
      setApprovedOntologyWriteTracked(
        request.reviewKind === 'ontology-write' && selectedKind === 'allow_once'
          ? request
          : null,
      );
      setPending(null);
      if (settlesBeforeWrite) {
        permissionDecisionTimerRef.current = holdFor(() => {
          permissionDecisionTimerRef.current = null;
          pendingResolverRef.current = null;
          resolve(optionId);
        }, approvalSettleMs);
        return;
      }
      pendingResolverRef.current = null;
      resolve(optionId);
    };
    pendingResolverRef.current = resolve;
    setPending({
      request,
      origin,
      ...(removing && withoutCard ? {
        removals: {
          slugs: [...removing.turn.removedConcepts, removing.slug],
          allowRest: () => {
            removing.turn.removalsAllowed = true;
            answer(withoutCard.optionId);
          },
        },
      } : {}),
      resolve: answer,
    });
  });
  openAsksRef.current += 1;
  const result = askChainRef.current.then(present, present).finally(() => {
    openAsksRef.current -= 1;
  });
  askChainRef.current = result;
  return result;
}
