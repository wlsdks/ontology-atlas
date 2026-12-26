import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { AcpEvent, AcpTurnCompletion, AcpTurnStart } from '@/features/acp-session';
import { useLocalVaultActions } from '@/entities/vault-session';
import { turnScreen, useActiveTurn, useTurnStage, useWorkRunSnapshot, workRuns, type TurnWorkReport } from '@/features/work-run';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import {
  nativeOrganizationMeasures,
  nativeOrganizationOverview,
  type OrganizationMeasures,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useToast } from '@/shared/ui';
import {
  organizationDocumentSlug,
  organizationDocumentWritten,
  organizationKeepKey,
  organizationTurnScope,
  type OrganizationTurnWrite,
  stopConversationTurn,
  turnToolEvents,
  useOrganizationAgent,
  useOrganizationRequestPress,
} from '@/widgets/acp-chat-panel';

import { buildFindMeasuresRequest, goalsToSearch, sourcesForMeasures } from '../lib/find-measures-request';
import { findArrival, goalQuestions, type FindArrival } from './find-arrival';

const NOTHING: OrganizationMeasures = { goals: [], goalsWithout: [] };

/** A find request from its press until its turn starts: what the folder held before it, to say what arrived. */
interface FindRequest {
  rootPath: string;
  text: string;
  sources: string[];
  before: OrganizationMeasures;
  questionsBefore: number;
}

/**
 * "Find measures in the sources": one agent turn in the organization folder's conversation that
 * reads the goals and the sources they cite and writes measure claims and open questions on goal
 * documents. A press reads the folder, makes its shape file current, and hands the request to the
 * dock; a second press while one prepares or runs sends nothing. When the turn ends the measures
 * are read again and `arrival` says what it added.
 */
export function useFindMeasures({ rootPath, folder, folderName, locale, reread }: {
  rootPath: string | null;
  /** The open folder's session scope, which holds one writer at a time. */
  folder: string;
  folderName: string;
  locale: string;
  /** Reads the screen's list again. */
  reread: () => void;
}) {
  const t = useTranslations('organization');
  const toast = useToast();
  const { markSelfWrite } = useLocalVaultActions();
  const agent = useOrganizationAgent(rootPath);
  const { preparing, prepare } = useOrganizationRequestPress(rootPath);
  const owner = `measures:${rootPath ?? ''}:${agent.runtime?.id ?? ''}`;
  useTurnStage(owner, agent.open);
  const folderTurnActive = useActiveTurn(folder) !== null;

  const startingRef = useRef<FindRequest | null>(null);
  const [starting, setStarting] = useState<FindRequest | null>(null);
  const [turnRootPath, setTurnRootPath] = useState<string | null>(null);
  // A ref beside the state: a write is reported before the render that started its turn runs effects.
  const [ownTurn, setOwnTurn] = useState<string | null>(null);
  const ownTurnRef = useRef<string | null>(null);
  const changeOwnTurn = useCallback((change: (current: string | null) => string | null) => {
    const next = change(ownTurnRef.current);
    ownTurnRef.current = next;
    setOwnTurn(next);
  }, []);
  const [arrived, setArrived] = useState<{ rootPath: string; value: FindArrival } | null>(null);
  const [sentSources, setSentSources] = useState<readonly string[]>([]);
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    openRootRef.current = rootPath;
  }, [rootPath]);

  const here = (path: string | null) => path !== null && path === rootPath;
  /** This screen's own request, from the press until the read after its turn. */
  const finding = preparing || here(starting?.rootPath ?? null) || here(ownTurn);
  const running = finding || here(turnRootPath) || folderTurnActive;
  const dockReady = agent.route === 'agent' && Boolean(agent.runtime && rootPath);
  const connecting = !dockReady && agent.route !== 'unavailable';

  // A find turn's card opens this screen; its conversation stands in the dock.
  const snapshot = useWorkRunSnapshot();
  const { setOpen: setDockOpen, start, withdraw, goesOn } = agent;
  useEffect(() => {
    const door = snapshot.turnDoor;
    const entry = door ? snapshot.runs.get(`turn:${door.turnId}`) : null;
    if (!door || entry?.kind !== 'turn' || turnScreen(entry.run) !== 'measures' || entry.run.folder !== folder) return;
    workRuns.takeTurnDoor(door.turnId);
    setDockOpen(true);
  }, [folder, setDockOpen, snapshot]);

  const press = useCallback(async () => {
    if (!rootPath || !dockReady || running) return;
    const read = async (): Promise<FindRequest | null> => {
      const today = todayStamp();
      const [overview, before] = await Promise.all([nativeOrganizationOverview(rootPath, today), nativeOrganizationMeasures(rootPath, today)]);
      if (!overview) return null;
      const sources = sourcesForMeasures(overview, before);
      const text = buildFindMeasuresRequest({ vaultRoot: rootPath, goals: goalsToSearch(overview, before), sources, locale });
      return { rootPath, text, sources, before: before ?? NOTHING, questionsBefore: goalQuestions(overview) };
    };
    const send = (next: FindRequest) => {
      // The ref too: a session already ready starts the turn before the next render.
      startingRef.current = next;
      setStarting(next);
      setSentSources(next.sources);
      setArrived(null);
      start(next.text, t('measures.findLine', { count: next.sources.length }), 'find-measures');
    };
    try {
      await prepare(rootPath, read, send);
    } catch {
      toast.show(t('readFailed'), 'error');
    }
  }, [dockReady, locale, prepare, rootPath, running, start, t, toast]);

  // A request the session did not start, or one the person closed the dock on, is taken back.
  const openingNonce = agent.openingRequest?.nonce ?? null;
  const giveBackRequest = useCallback((nonce: number) => {
    if (nonce !== openingNonce || startingRef.current === null) return;
    startingRef.current = null;
    setStarting(null);
    withdraw(nonce);
  }, [openingNonce, withdraw]);
  const closeDock = () => {
    if (openingNonce !== null) giveBackRequest(openingNonce);
    agent.setOpen(false);
  };

  const handleTurnStarted = useCallback((turnStart: AcpTurnStart) => {
    const pending = startingRef.current?.text === turnStart.text ? startingRef.current : null;
    if (pending) {
      startingRef.current = null;
      setStarting(null);
    }
    const startedIn = turnStart.vaultRoot;
    setTurnRootPath(startedIn);
    if (pending && startedIn) changeOwnTurn(() => startedIn);
    const turnId = startedIn
      ? workRuns.beginTurn({ folder, folderName, owner, runtimeId: turnStart.runtimeId, agent: agent.runtime?.label ?? '', door: pending ? 'find-measures' : 'typed-measures', request: pending ? '' : turnStart.text, startedAt: Date.now(), stop: () => stopConversationTurn(organizationKeepKey(startedIn, turnStart.runtimeId)) })
      : null;
    return async (completion: AcpTurnCompletion) => {
      if (turnId !== null && startedIn) {
        workRuns.finishTurn(turnId, { outcome: completion.outcome, events: turnToolEvents(completion), vaultRoot: startedIn }, Date.now());
      }
      setTurnRootPath((current) => (current === startedIn ? null : current));
      try {
        // A turn that ends after the folder was switched says nothing about the folder now open.
        if (!startedIn || openRootRef.current !== startedIn) return;
        reread();
        if (pending && goesOn(openingNonce)) {
          startingRef.current = pending;
          setStarting(pending);
          return;
        }
        if (!pending || completion.outcome !== 'completed') return;
        const today = todayStamp();
        const [after, overview] = await Promise.all([
          nativeOrganizationMeasures(startedIn, today),
          nativeOrganizationOverview(startedIn, today),
        ]).catch(() => [null, null] as const);
        if (!after || openRootRef.current !== startedIn) return;
        const questionsAfter = overview ? goalQuestions(overview) : pending.questionsBefore;
        setArrived({ rootPath: startedIn, value: findArrival(pending.before, after, pending.questionsBefore, questionsAfter) });
      } finally {
        changeOwnTurn((current) => (current === startedIn ? null : current));
      }
    };
  }, [agent.runtime?.label, changeOwnTurn, folder, folderName, goesOn, openingNonce, owner, reread]);

  const observeWork = useCallback((work: TurnWorkReport | null) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null) workRuns.observeTurnWork(turnId, work, Date.now());
  }, [owner]);
  // A goal this screen's turn writes is told in the sentence at its end, not by the folder's change toasts.
  const observeTool = useCallback((event: Extract<AcpEvent, { kind: 'tool' }>) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null && rootPath) workRuns.observeTurnTool(turnId, event, rootPath);
    const slug = rootPath && ownTurnRef.current === rootPath ? organizationDocumentWritten(event, rootPath) : null;
    if (slug) markSelfWrite(slug);
  }, [markSelfWrite, owner, rootPath]);
  const autoDecide = useCallback((request: OrganizationTurnWrite) => {
    if (!rootPath) return null;
    const slug = request.toolKind === 'edit' && ownTurnRef.current === rootPath ? organizationDocumentSlug(request.filePath, rootPath) : null;
    if (slug) markSelfWrite(slug);
    return organizationTurnScope(request, rootPath);
  }, [markSelfWrite, rootPath]);
  const isOutsidePlace = useCallback((request: OrganizationTurnWrite) => rootPath !== null && organizationTurnScope(request, rootPath) !== null, [rootPath]);

  return {
    agent,
    dockReady,
    connecting,
    /** This screen's find request is being prepared, waits to start, or runs. */
    finding,
    /** Any writer of the folder is at work: this screen's find, or a turn from another screen. */
    running,
    press,
    arrival: arrived && arrived.rootPath === rootPath ? arrived.value : null,
    dock: {
      sentSources,
      onClose: closeDock,
      autoDecide,
      isOutsidePlace,
      onTurnStarted: handleTurnStarted,
      onOpeningRequestUnsent: giveBackRequest,
      onTurnWorkChange: observeWork,
      onTerminalToolObservation: observeTool,
    },
  };
}
