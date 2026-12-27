import type { Dispatch, RefObject, SetStateAction } from 'react';

import type { AcpClient } from '../acp-client';
import type { FixAgentStart } from '@/shared/lib/agent-chat/tauri-acp-session';
import { nextEventId, type AcpEvent } from '../conversation/acp-events';
import { GATED_SESSION_MODE } from '../runtime-wiring/runtime-gate';
import { sessionSystemPrompt } from '../runtime-wiring/vault-handoff-prompt';
import { vaultWriteConsentOn } from '../runtime-wiring/vault-mcp-server';
import { applyCurrentMode, isInAskingMode, modeAsks, type AcpSessionChoices } from '../session-choices/acp-session-choices';
import { askingModeOf, modeKeepsGate } from '../session-choices/mode-safety';
import { doesStandApart, lastSeenMode, rememberOfferedModels, rememberSeenMode, rememberStandsApart, rememberedModel } from '../session-choices/remembered-choices';
import { preferredConversationModel, readAgentDefaults } from '@/shared/lib/preferences/agent-default-preferences';
import { latestSession, orderSessionsByRecency } from '../session-recency';
import type { AcpSessionSummary } from '../session-summaries';
import { MODE_FAILED, NEW_CHAT_MODE_FAILED } from '../trouble/acp-trouble';
import { withEndedEarlyMarks } from '../turns/ended-early';
import { withToldWork } from '../turns/told-work';
import { sessionsInHand } from './sessions-in-hand';
import { createSessionReplay, type SessionReplay } from '../session-updates/session-replay';

export interface SessionOpening {
  client: AcpClient;
  runtimeId: string;
  vaultRoot: string;
  mcpServers: unknown[] | undefined;
  hasVaultMcp: boolean;
  locale: string;
  rememberChoices: boolean;
  /** Ask before every write, read when the mode is judged. */
  asksEveryWrite: () => boolean;
  isStale: () => boolean;
  resumeIdRef: RefObject<string | null>;
  resumeLatestRef: RefObject<boolean>;
  /** Opened instead of the latest while the agent lists it; one it then cannot load leaves a blank one. */
  resumeFirstRef: RefObject<string | null>;
  standsApartRef: RefObject<boolean>;
  /** Whose conversation it becomes, in `sessionsInHand`. */
  panel: object;
  freshRequestedRef: RefObject<boolean>;
  disposedRef: RefObject<boolean>;
  systemPromptAppendixRef: RefObject<string | null>;
  sessionIdRef: RefObject<string | null>;
  /** The conversation the rows on the screen belong to; it outlives a stop, as they do. */
  shownSessionIdRef: RefObject<string | null>;
  replayRef: RefObject<SessionReplay | null>;
  sessionConsentRef: RefObject<boolean>;
  latestUserRequestRef: RefObject<string | null>;
  setSessions: Dispatch<SetStateAction<AcpSessionSummary[]>>;
  updateEvents: (update: (previous: AcpEvent[]) => AcpEvent[]) => void;
  keepDiagnostic: (line: string) => void;
  /**
   * How a fix session's agent starts so its commands run in its own sandbox (`acpFixAgentStart`);
   * null for any other session, or an agent Atlas cannot start that way.
   */
  fixStart?: FixAgentStart | null;
}

export interface OpenedSession {
  choices: AcpSessionChoices;
  /** False for a conversation nobody has said anything in. */
  isLoaded: boolean;
  /** The mode the person last saw this conversation in, when it did not open in that one. */
  leftMode: string | null;
  /** The mode the session opened in when that mode removes the permission gate; null when the gate stands. */
  gateRemovedMode: string | null;
  /** Whether a fix session opened new with its agent's sandbox and mode; otherwise each command asks. */
  fixSandboxed: boolean;
}

/** The kept or default model, only when this adapter offers it and the session is not already on it. */
export function keptModelToApply(choices: AcpSessionChoices, keptModelId: string | null): string | null {
  if (keptModelId === null || keptModelId === choices.currentModelId) return null;
  return choices.models.some((model) => model.id === keptModelId) ? keptModelId : null;
}

/**
 * The mode to set before the first prompt, or null to leave the agent where it is. An agent can bring a
 * loaded conversation back in a mode its person had left (claude-agent-acp 0.119.2 does with
 * `bypassPermissions`), so a loaded one is always set: the mode last seen, or one that asks.
 */
function modeToHold(choices: AcpSessionChoices, { runtimeId, isLoaded, seenModeId, asksEveryWrite }: {
  runtimeId: string;
  isLoaded: boolean;
  seenModeId: string | null;
  asksEveryWrite: boolean;
}): string | null {
  if (choices.modes.length === 0 && choices.currentModeId === null) return null;
  const isAsking = isInAskingMode(choices);
  if (!isLoaded) return asksEveryWrite && !isAsking ? askingModeOf(runtimeId) : null;
  const seen = choices.modes.find((mode) => mode.id === seenModeId);
  if (seen && (!asksEveryWrite || modeAsks(choices, seen.id))) return seen.id;
  return isAsking ? choices.currentModeId : askingModeOf(runtimeId);
}

/** The one line this start may already have put on the screen, before its conversation opened. */
const isGateOff = (event: AcpEvent) => event.kind === 'notice' && event.text === 'gate-off';

/**
 * Resumes or creates the conversation on a client that has finished its handshake, then applies
 * the kept model (else the app's default model for this tool) and raises the permission gate. Null when a newer start superseded this one.
 * Throws when the gate cannot be raised: ready with no gate would make "outside the folder, we ask
 * first" a lie.
 */
export async function openSession(opening: SessionOpening): Promise<OpenedSession | null> {
  const {
    client,
    runtimeId,
    vaultRoot,
    mcpServers,
    hasVaultMcp,
    locale,
    rememberChoices,
    asksEveryWrite,
    isStale,
    resumeIdRef,
    resumeLatestRef,
    resumeFirstRef,
    standsApartRef,
    panel,
    freshRequestedRef,
    disposedRef,
    systemPromptAppendixRef,
    sessionIdRef,
    shownSessionIdRef,
    replayRef,
    sessionConsentRef,
    latestUserRequestRef,
    setSessions,
    updateEvents,
    keepDiagnostic,
    fixStart = null,
  } = opening;
  // Read before the session is created: only that order changes which one is created. An adapter
  // without `session/list` yields an empty list and falls to `newSession`.
  if (!resumeIdRef.current && !resumeLatestRef.current && !freshRequestedRef.current) {
    // One conversation and no other: asked for by its id, since a list that lacks it would lead to someone else's.
    resumeIdRef.current = resumeFirstRef.current;
  }
  if (!resumeIdRef.current && resumeLatestRef.current && !freshRequestedRef.current) {
    const known = await client.listSessions(vaultRoot).catch(() => [] as AcpSessionSummary[]);
    if (!isStale()) {
      const ordered = orderSessionsByRecency(known);
      if (!disposedRef.current) setSessions(ordered);
      const asked = ordered.find((candidate) => candidate.sessionId === resumeFirstRef.current);
      resumeIdRef.current = (asked ?? latestSession(ordered.filter(({ sessionId }) => !doesStandApart(sessionId) && !sessionsInHand.isOfAnother(panel, sessionId))))?.sessionId ?? null;
    }
  }
  let isLoaded = false;
  let session: { sessionId: string; choices: AcpSessionChoices } | null = null;
  const resumeId = resumeIdRef.current;
  if (resumeId && !isStale()) sessionsInHand.take(panel, resumeId);
  const replay = resumeId ? createSessionReplay(resumeId, shownSessionIdRef.current === resumeId) : null;
  replayRef.current = replay;
  if (resumeId && replay) {
    try {
      session = await client.loadSession({
        sessionId: resumeId,
        cwd: vaultRoot,
        mcpServers,
        appendSystemPrompt: sessionSystemPrompt(hasVaultMcp, locale, systemPromptAppendixRef.current),
        meta: withToldWork(runtimeId, fixStart?.sessionMeta ?? null),
      });
      isLoaded = true;
    } catch {
      keepDiagnostic('resume-failed');
    }
    // The stop that superseded this start may have named another conversation to resume.
    if (isStale()) return null;
    resumeIdRef.current = null;
    replay.loading = false;
  }
  if (replay && !session && replay.rows.length > 0) {
    // What came stands before the new conversation opens, so it stands even when that fails too.
    replay.rows.push({ kind: 'notice', id: nextEventId(), text: 'replay-cut-short' });
    updateEvents((previous) => [...replay.rows, ...previous.filter(isGateOff)]);
  }
  try {
    session ??= await client.newSession({
      cwd: vaultRoot,
      mcpServers,
      appendSystemPrompt: sessionSystemPrompt(hasVaultMcp, locale, systemPromptAppendixRef.current),
      meta: withToldWork(runtimeId, fixStart?.sessionMeta ?? null),
    });
    if (!isLoaded && standsApartRef.current) rememberStandsApart(session.sessionId);
  } catch (error) {
    // Nothing opened, so the refusal says nothing of that conversation: the next start asks for it again.
    if (!isStale()) resumeIdRef.current = resumeId;
    throw error;
  }
  if (replay && session.sessionId !== replay.sessionId) {
    latestUserRequestRef.current = null;
    if (replay.rows.length === 0) {
      updateEvents((previous) => [...previous, { kind: 'notice', id: nextEventId(), text: 'not-reopened' }]);
    }
  }
  if (session.sessionId !== replay?.sessionId) replayRef.current = null;
  else if (shownSessionIdRef.current !== session.sessionId) {
    updateEvents((previous) => [...withEndedEarlyMarks(replay.sessionId, replay.rows), ...previous.filter(isGateOff)]);
  }
  sessionIdRef.current = session.sessionId;
  shownSessionIdRef.current = session.sessionId;
  sessionConsentRef.current = vaultWriteConsentOn(mcpServers);

  let choices = session.choices;
  if (rememberChoices) rememberOfferedModels(runtimeId, choices.models);
  // Before the gate below, so the gated mode is the last thing this start applies.
  const keptModelId = keptModelToApply(
    choices,
    rememberChoices
      ? preferredConversationModel(rememberedModel(vaultRoot, runtimeId), runtimeId, readAgentDefaults().conversation)
      : null,
  );
  if (keptModelId !== null && await client.setModel(session.sessionId, keptModelId)) {
    choices = { ...choices, currentModelId: keptModelId };
  }
  // `setModel` swallows the rejection a stop causes, so a superseded start ends here.
  if (isStale()) return null;

  // Raise the permission gate: codex is held only by session mode, applied to measured runtimes
  // (`runtime-gate.ts`). Another agent's mode is set where it may not be the one the person expects.
  // Without the agent's word that it is in that mode the conversation is not opened, so no prompt goes out.
  const gatedMode = GATED_SESSION_MODE[runtimeId];
  const isUnderFixMode = fixStart !== null && (!asksEveryWrite() || modeAsks(choices, fixStart.mode));
  const seenModeId = isLoaded && rememberChoices ? lastSeenMode(session.sessionId) : null;
  const heldMode = gatedMode ?? (isUnderFixMode ? null : modeToHold(choices, {
    runtimeId,
    isLoaded,
    seenModeId,
    asksEveryWrite: asksEveryWrite(),
  }));
  if (heldMode) {
    const isHeld = await client.setMode(session.sessionId, heldMode);
    if (isStale()) return null;
    if (!isHeld || (!gatedMode && asksEveryWrite() && !modeAsks(choices, heldMode))) {
      const failure = `${isLoaded || gatedMode ? MODE_FAILED : NEW_CHAT_MODE_FAILED}${heldMode}`;
      keepDiagnostic(failure);
      throw new Error(failure);
    }
    // The answer that opened the session is from before; the dropdown would show a stale value.
    choices = { ...choices, currentModeId: heldMode };
  }

  // A fix's mode lets its sandbox run commands without a card, set on a resumed conversation too,
  // which may come back in any mode. Refused, only a gated mode already applied is known to ask;
  // otherwise the session might approve for itself, so it does not open.
  let fixSandboxed = false;
  if (fixStart && isUnderFixMode) {
    fixSandboxed = await client.setMode(session.sessionId, fixStart.mode);
    if (isStale()) return null;
    if (fixSandboxed) choices = { ...choices, currentModeId: fixStart.mode };
    else {
      const failure = `fix-mode-failed:${fixStart.mode}`;
      keepDiagnostic(failure);
      if (!gatedMode) throw new Error(failure);
    }
  }

  // A resumed `session/load` can start in a mode the filter hides. Runs after the gate: the
  // applied mode is where the session is. The fix's own mode is Atlas's choice, said apart.
  const openingMode = client.modeOf(session.sessionId) ?? choices.currentModeId;
  const openedWithoutGate = openingMode !== null && !modeKeepsGate(openingMode) && !fixSandboxed;
  if (openingMode !== null) choices = applyCurrentMode(choices, openingMode);
  const leftMode = seenModeId !== null && seenModeId !== openingMode ? seenModeId : null;
  if (rememberChoices && openingMode !== null && modeKeepsGate(openingMode)) rememberSeenMode(session.sessionId, openingMode);
  return { choices, isLoaded, leftMode, gateRemovedMode: openedWithoutGate ? openingMode : null, fixSandboxed };
}
