import { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLocale } from 'use-intl';

import { tellAsking } from '@/shared/lib/agent-chat/tell-asking';
import { useAskBeforeEveryWrite } from '@/shared/lib/preferences/agent-write-preferences';

import { useIdleStop } from '../idle-stop';
import { askingChoices, isInAskingMode } from '../session-choices/acp-session-choices';
import { isSameTrouble } from '../trouble/acp-trouble';
import type { StaysFor, useAcpSession, UseAcpSessionOptions } from '../use-acp-session';
import { createHeldSession, type HeldSessionOptions } from './held-session';

/** What a screen may ask of a conversation the app holds: the person's own chat, with no rule of the screen over its writes. */
export type UseHeldSessionOptions = Omit<UseAcpSessionOptions, 'autoDecide' | 'onToolSettled' | 'readMoreServers' | 'fixId' | 'rememberChoices' | 'undoableTurns'>;

/** What a session of the page's own gives, and when the open turn began: a page that was loaded meanwhile cannot tell. */
type Held = Omit<ReturnType<typeof useAcpSession>, 'cancel'> & { turnStartedAt?: number | null };

/** Either way to hold a conversation. */
export type UseSession = (options: UseAcpSessionOptions) => ReturnType<typeof useHeldSession>;

/**
 * One conversation with an agent, held by the app and only drawn here. It returns what `useAcpSession`
 * does, so a panel takes either.
 */
export function useHeldSession(options: UseHeldSessionOptions): Held {
  const { runtimeId, vaultRoot, putAway = false, leftAtRest = false } = options;
  const wishes: HeldSessionOptions = {
    runtimeId, vaultRoot, putAway,
    locale: useLocale(),
    runtimeLabel: options.runtimeLabel ?? null,
    mcpServers: options.mcpServers,
    systemPromptAppendix: options.systemPromptAppendix ?? null,
    resumeLatest: options.resumeLatest === true,
    resumeFirst: options.resumeFirst ?? null,
    approvalSettleMs: options.approvalSettleMs ?? 0,
    onWorkReceipt: options.onWorkReceipt,
    onTurnStarted: options.onTurnStarted,
    captureTaskBaseline: options.captureTaskBaseline,
    turnReadOnly: options.turnReadOnly,
    turnOutlivesScreen: options.turnOutlivesScreen,
    standsApart: options.standsApart === true,
    onWorkEnded: options.onWorkEnded,
    folderHeld: options.folderHeld === true,
  };
  const [session] = useState(() => createHeldSession(wishes));
  // Before the effects of the panel, which start and send with the options of this render.
  useLayoutEffect(() => session.wish(wishes));
  const shown = useSyncExternalStore(session.subscribe, session.read, session.read);

  // A conversation is of one program in one folder, and ends with either.
  useEffect(() => {
    session.open();
    return () => session.dispose();
  }, [session, runtimeId, vaultRoot]);

  const askBeforeEveryWrite = useAskBeforeEveryWrite();
  useEffect(() => void tellAsking(), [askBeforeEveryWrite]);

  const { status, error, retriedError, choices, commands, pending, resting } = shown;
  const isIdle = putAway && !resting && (status === 'ready' || status === 'error') && pending === null;
  const end = useCallback(async (running: boolean | null) => {
    if (session.isAtRest()) await session.restUnasked(running);
  }, [session]);
  const { stays, look } = useIdleStop({ isIdle, leftAtRest, whatRuns: session.leftRunning, wasTold: session.wasToldRunning, end });
  const staysFor = useMemo<StaysFor | null>(() => stays && { work: stays, commands, look, end: () => void session.stop(true) }, [commands, look, session, stays]);
  const shownChoices = useMemo(() => (askBeforeEveryWrite ? askingChoices(choices) : choices), [askBeforeEveryWrite, choices]);

  return {
    ...shown,
    choices: shownChoices,
    staysFor,
    failedAgain: error !== null && retriedError !== null && isSameTrouble(retriedError, error),
    writesWithoutCard: !(askBeforeEveryWrite && isInAskingMode(choices)),
    chooseModel: session.chooseModel,
    chooseMode: session.chooseMode,
    start: session.start,
    send: session.send,
    sendInvestigation: session.sendInvestigation,
    stopTurn: session.stopTurn,
    stop: session.stop,
    leftRunning: session.leftRunning,
    commandRuns: session.commandRuns,
    switchSession: session.switchSession,
    reopen: session.reopen,
    retry: session.retry,
    restOn: session.restOn,
  };
}
