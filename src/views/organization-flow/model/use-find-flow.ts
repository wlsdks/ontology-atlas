import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';

import type { AcpEvent, AcpTurnCompletion, AcpTurnStart } from '@/features/acp-session';
import { useLocalVaultActions } from '@/entities/vault-session';
import { turnScreen, useActiveTurn, useTurnStage, useWorkRunSnapshot, workRuns, type TurnWorkReport } from '@/features/work-run';
import { todayStamp } from '@/shared/lib/organization/today-stamp';
import {
  nativeOrganizationFlow,
  nativeOrganizationOverview,
  type OrganizationFlow,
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

import { buildFindFlowRequest, processToFind, sourcesForFlow, stepsInFlow } from '../lib/find-flow-request';
import { findFlowArrival, workQuestions, type FindFlowArrival } from './find-flow-arrival';

const NOTHING: OrganizationFlow = { processes: [], withoutSteps: [] };

/** A find request from its press until its turn starts: what the folder held before it, to say what arrived. */
interface FindRequest {
  rootPath: string;
  process: { slug: string; title: string };
  text: string;
  sources: string[];
  before: OrganizationFlow;
  questionsBefore: number;
}

/**
 * "Find the flow in the sources": one agent turn in the organization folder's conversation that
 * reads one work, its steps and the sources they cite and writes steps, their order and open
 * questions under `organization/work/`. A press reads the folder, makes its shape file current, and
 * hands the request to the dock; a second press while one prepares or runs sends nothing. When the
 * turn ends the flow is read again and `arrival` says what it added to that work.
 */
export function useFindFlow({ rootPath, folder, folderName, locale, reread }: {
  rootPath: string | null;
  /** The open folder's session scope, which holds one writer at a time. */
  folder: string;
  folderName: string;
  locale: string;
  /** Reads the screen's flow again. */
  reread: () => void;
}) {
  const t = useTranslations('organization');
  const toast = useToast();
  const { markSelfWrite } = useLocalVaultActions();
  const agent = useOrganizationAgent(rootPath);
  const { preparing, prepare } = useOrganizationRequestPress(rootPath);
  const owner = `flow:${rootPath ?? ''}:${agent.runtime?.id ?? ''}`;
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
  const [arrived, setArrived] = useState<{ rootPath: string; value: FindFlowArrival } | null>(null);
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
    if (!door || entry?.kind !== 'turn' || turnScreen(entry.run) !== 'flow' || entry.run.folder !== folder) return;
    workRuns.takeTurnDoor(door.turnId);
    setDockOpen(true);
  }, [folder, setDockOpen, snapshot]);

  const press = useCallback(async (slug: string) => {
    if (!rootPath || !dockReady || running) return;
    const read = async (): Promise<FindRequest | null> => {
      const today = todayStamp();
      const [overview, before] = await Promise.all([nativeOrganizationOverview(rootPath, today), nativeOrganizationFlow(rootPath, today)]);
      // The steps come from the flow answer this press already read: Rust decides which works are steps.
      const steps = stepsInFlow(before ?? NOTHING, slug);
      const process = overview ? processToFind(overview, slug, steps) : null;
      if (!overview || !process) return null;
      const sources = sourcesForFlow(overview, slug, steps);
      const text = buildFindFlowRequest({ vaultRoot: rootPath, process, sources, locale });
      return { rootPath, process: { slug: process.slug, title: process.title }, text, sources, before: before ?? NOTHING, questionsBefore: workQuestions(overview) };
    };
    const send = (next: FindRequest) => {
      // The ref too: a session already ready starts the turn before the next render.
      startingRef.current = next;
      setStarting(next);
      setSentSources(next.sources);
      setArrived(null);
      start(next.text, t('flow.findLine', { count: next.sources.length }), 'find-flow');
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
      ? workRuns.beginTurn({ folder, folderName, owner, runtimeId: turnStart.runtimeId, agent: agent.runtime?.label ?? '', door: pending ? 'find-flow' : 'typed-flow', request: pending ? '' : turnStart.text, startedAt: Date.now(), stop: () => stopConversationTurn(organizationKeepKey(startedIn, turnStart.runtimeId)) })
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
          nativeOrganizationFlow(startedIn, today),
          nativeOrganizationOverview(startedIn, today),
        ]).catch(() => [null, null] as const);
        if (!after || openRootRef.current !== startedIn) return;
        const questionsAfter = overview ? workQuestions(overview) : pending.questionsBefore;
        setArrived({ rootPath: startedIn, value: findFlowArrival(pending.process, pending.before, after, pending.questionsBefore, questionsAfter) });
      } finally {
        changeOwnTurn((current) => (current === startedIn ? null : current));
      }
    };
  }, [agent.runtime?.label, changeOwnTurn, folder, folderName, goesOn, openingNonce, owner, reread]);

  const observeWork = useCallback((work: TurnWorkReport | null) => {
    const turnId = workRuns.turnOwnedBy(owner);
    if (turnId !== null) workRuns.observeTurnWork(turnId, work, Date.now());
  }, [owner]);
  // A step this screen's turn writes is told in the sentence at its end, not by the folder's change toasts.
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
    /** The work this screen's request asks about, from the press until its turn starts. */
    findingFor: starting && here(starting.rootPath) ? starting.process.slug : null,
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
