import type { Dispatch, RefObject, SetStateAction } from 'react';

import type { AcpClient } from '../acp-client';
import type { FixAgentStart } from '@/shared/lib/agent-chat/tauri-acp';
import { nextEventId, type AcpEvent } from '../conversation/acp-events';
import { GATED_SESSION_MODE } from '../runtime-wiring/runtime-gate';
import { sessionSystemPrompt } from '../runtime-wiring/vault-handoff-prompt';
import { vaultWriteConsentOn } from '../runtime-wiring/vault-mcp-server';
import { applyCurrentMode, type AcpSessionChoices } from '../session-choices/acp-session-choices';
import { modeKeepsGate } from '../session-choices/mode-safety';
import { rememberOfferedModels, rememberedModel } from '../session-choices/remembered-choices';
import { preferredConversationModel, readAgentDefaults } from '@/shared/lib/preferences/agent-default-preferences';
import { latestSession, orderSessionsByRecency } from '../session-recency';
import type { AcpSessionSummary } from '../session-summaries';
import { withEndedEarlyMarks } from '../turns/ended-early';
import { withToldWork } from '../turns/told-work';
import { createSessionReplay, type SessionReplay } from '../session-updates/session-replay';

export interface SessionOpening {
  client: AcpClient;
  runtimeId: string;
  vaultRoot: string;
  mcpServers: unknown[] | undefined;
  hasVaultMcp: boolean;
  locale: string;
  rememberChoices: boolean;
  isStale: () => boolean;
  resumeIdRef: RefObject<string | null>;
  resumeLatestRef: RefObject<boolean>;
  /** Opened instead of the latest while the agent lists it; one it then cannot load leaves a blank one. */
  resumeFirstRef: RefObject<string | null>;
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
    isStale,
    resumeIdRef,
    resumeLatestRef,
    resumeFirstRef,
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
  if (!resumeIdRef.current && resumeLatestRef.current && !freshRequestedRef.current) {
    const known = await client.listSessions(vaultRoot).catch(() => [] as AcpSessionSummary[]);
    if (!isStale()) {
      const ordered = orderSessionsByRecency(known);
      if (!disposedRef.current) setSessions(ordered);
      const asked = ordered.find((candidate) => candidate.sessionId === resumeFirstRef.current);
      resumeIdRef.current = (asked ?? latestSession(ordered))?.sessionId ?? null;
    }
  }
  let session: { sessionId: string; choices: AcpSessionChoices } | null = null;
  const resumeId = resumeIdRef.current;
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
  // (`runtime-gate.ts`). On failure the conversation is not opened.
  const gatedMode = GATED_SESSION_MODE[runtimeId];
  if (gatedMode) {
    if (await client.setMode(session.sessionId, gatedMode)) {
      // `session/new` answered from before the mode was applied; the dropdown would show a stale value.
      choices = { ...choices, currentModeId: gatedMode };
    } else {
      const failure = `gate-mode-failed:${gatedMode}`;
      keepDiagnostic(failure);
      throw new Error(failure);
    }
  }

  // A fix's mode lets its sandbox run commands without a card, set on a resumed conversation too,
  // which may come back in any mode. Refused, only a gated mode already applied is known to ask;
  // otherwise the session might approve for itself, so it does not open.
  let fixSandboxed = false;
  if (fixStart) {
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
  const openingMode = choices.currentModeId;
  const openedWithoutGate = openingMode !== null && !modeKeepsGate(openingMode) && !fixSandboxed;
  if (openingMode !== null) choices = applyCurrentMode(choices, openingMode);
  return { choices, gateRemovedMode: openedWithoutGate ? openingMode : null, fixSandboxed };
}
