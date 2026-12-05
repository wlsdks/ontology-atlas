import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { AcpEvent, AcpTurnCompletion, AcpTurnStart } from '@/features/acp-session';
import { useLocalVaultActions } from '@/entities/vault-session';
import { turnScreen, useActiveTurn, useTurnStage, useWorkRunSnapshot, workRuns, type TurnWorkReport } from '@/features/work-run';
import {
  nativeOrganizationMeasures,
  nativeOrganizationOverview,
  type OrganizationMeasures,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useToast } from '@/shared/ui';
import {
  organizationDocumentSlug,
  organizationDocumentWritten,
  organizationTurnScope,
  turnToolEvents,
  useOrganizationAgent,
  useOrganizationShapeRefresh,
  type OrganizationTurnWrite,
} from '@/widgets/acp-chat-panel';

import { buildFindMeasuresRequest, goalsToSearch, sourcesForMeasures } from '../lib/find-measures-request';
import { findArrival, goalQuestions, type FindArrival } from './find-arrival';
import { todayStamp } from './use-measures-read';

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
  const refreshShapeFile = useOrganizationShapeRefresh();
  const owner = `measures:${rootPath ?? ''}:${agent.runtime?.id ?? ''}`;
  useTurnStage(owner, agent.open);
  const folderTurnActive = useActiveTurn(folder) !== null;

  const pressingRef = useRef(false);
  const [preparing, setPreparing] = useState<string | null>(null);
  const startingRef = useRef<FindRequest | null>(null);
  const [starting, setStarting] = useState<FindRequest | null>(null);
  const [turnRootPath, setTurnRootPath] = useState<string | null>(null);
  const [ownTurn, setOwnTurn] = useState<string | null>(null);
  const [arrived, setArrived] = useState<{ rootPath: string; value: FindArrival } | null>(null);
  const [sentSources, setSentSources] = useState<readonly string[]>([]);
  const openRootRef = useRef(rootPath);
  useEffect(() => {
    openRootRef.current = rootPath;
  }, [rootPath]);

  const here = (path: string | null) => path !== null && path === rootPath;
  /** This screen's own request, from the press until the read after its turn. */
  const finding = here(preparing) || here(starting?.rootPath ?? null) || here(ownTurn);
  const running = finding || here(turnRootPath) || folderTurnActive;
  const dockReady = agent.route === 'agent' && Boolean(agent.runtime && rootPath);
  const connecting = !dockReady && agent.route !== 'unavailable';

  // A find turn's card opens this screen; its conversation stands in the dock.
  const snapshot = useWorkRunSnapshot();
  const { setOpen: setDockOpen, start, withdraw } = agent;
  useEffect(() => {
    const door = snapshot.turnDoor;
    const entry = door ? snapshot.runs.get(`turn:${door.turnId}`) : null;
    if (!door || entry?.kind !== 'turn' || turnScreen(entry.run) !== 'measures' || entry.run.folder !== folder) return;
    workRuns.takeTurnDoor(door.turnId);
    setDockOpen(true);
  }, [folder, setDockOpen, snapshot]);

  const press = useCallback(async () => {
    if (!rootPath || !dockReady || running || pressingRef.current) return;
    pressingRef.current = true;
    setPreparing(rootPath);
    try {
      const today = todayStamp();
      const [overview, before] = await Promise.all([nativeOrganizationOverview(rootPath, today), nativeOrganizationMeasures(rootPath, today)]);
      if (!overview || openRootRef.current !== rootPath) return;
      if (!(await refreshShapeFile())) return;
      const sources = sourcesForMeasures(overview, before);
      const text = buildFindMeasuresRequest({ vaultRoot: rootPath, goals: goalsToSearch(overview, before), sources, locale });
      const next: FindRequest = { rootPath, text, sources, before: before ?? NOTHING, questionsBefore: goalQuestions(overview) };
      // The ref too: a session already ready starts the turn before the next render.
      startingRef.current = next;
      setStarting(next);
      setSentSources(sources);
      setArrived(null);
      start(text, t('measures.findLine', { count: sources.length }), 'find-measures');
    } catch {
      toast.show(t('readFailed'), 'error');
    } finally {
      pressingRef.current = false;
      setPreparing(null);
    }
  }, [dockReady, locale, refreshShapeFile, rootPath, running, start, t, toast]);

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
    if (pending && startedIn) setOwnTurn(startedIn);
    const turnId = pending && startedIn
      ? workRuns.beginTurn({ folder, folderName, owner, runtimeId: turnStart.runtimeId, agent: agent.runtime?.label ?? '', door: 'find-measures', request: '', startedAt: Date.now() })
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
        setOwnTurn((current) => (current === startedIn ? null : current));
      }
    };
  }, [agent.runtime?.label, folder, folderName, owner, reread]);

  const observeWork = useCallback((work: TurnWorkReport | null) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null) workRuns.observeTurnWork(turnId, work, Date.now());
  }, [owner]);
  // A goal this screen's turn writes is told in the sentence at its end, not by the folder's change toasts.
  const observeTool = useCallback((event: Extract<AcpEvent, { kind: 'tool' }>) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null && rootPath) workRuns.observeTurnTool(turnId, event, rootPath);
    const slug = rootPath && ownTurn === rootPath ? organizationDocumentWritten(event, rootPath) : null;
    if (slug) markSelfWrite(slug);
  }, [markSelfWrite, owner, ownTurn, rootPath]);
  const autoDecide = useCallback((request: OrganizationTurnWrite) => {
    if (!rootPath) return null;
    const slug = request.toolKind === 'edit' && ownTurn === rootPath ? organizationDocumentSlug(request.filePath, rootPath) : null;
    if (slug) markSelfWrite(slug);
    return organizationTurnScope(request, rootPath);
  }, [markSelfWrite, ownTurn, rootPath]);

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
      onTurnStarted: handleTurnStarted,
      onOpeningRequestUnsent: giveBackRequest,
      onTurnWorkChange: observeWork,
      onTerminalToolObservation: observeTool,
    },
  };
}
