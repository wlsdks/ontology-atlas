import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useTurnWait } from '@/shared/lib/git/repository/turn-wait';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { useWorkaroundFixes, useWorkaroundsReport } from '@/entities/workarounds';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { shouldSuppressGlobalShortcuts } from '../../lib/keyboard/blocking-surface';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { armMapLayoutMorph } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { useMapView, writeMapView } from '@/shared/lib/preferences/map-view-preferences';
import {
  workaroundMapFolderBrief,
  type PlaceId,
  type WorkaroundWeek,
} from '@/shared/lib/workarounds';
import { useWorkaroundsFixLoop } from '@/features/workarounds-fix';
import type { WorkaroundsLensProps } from '@/widgets/workarounds-lens';

import {
  chipOf,
  conceptOf,
  marksOfReport,
  marksOfWeek,
  marksOnMap,
  nodesByDocument,
  placeOfRank,
  withSteps,
  type WorkaroundLensMark,
  type WorkaroundsChip,
} from '../../lib/workarounds/lens-marks';
import { selectLensPlaceRouteState, type HomeRouteState } from '../route-state/url-state';
import type { HomeRouteStateUpdateOptions } from '../route-state/use-home-route-state';

const RANK_KEYS = ['1', '2', '3', '4', '5'] as const;

interface Options {
  routeLens: HomeRouteState['lens'];
  /** The chosen place, kept on the address as a chosen concept is, so Back, the menu and a relaunch return to it. */
  routePlaceId: HomeRouteState['lensPlaceId'];
  /** Whether the map shows one path alone. */
  pathShown: boolean;
  /** The map out of whatever view would keep a concept off it. */
  showingConcept: (current: HomeRouteState, nodeId: string) => HomeRouteState;
  /** The concept whose card is open; the card and a place's details stand in one seat, so the last chosen has it. */
  openConceptId: string | null;
  /** Lets the open concept go everywhere but the address, which the choice of a place writes itself. */
  leaveConcept: () => void;
  setRouteState: (
    updater: Partial<HomeRouteState> | ((current: HomeRouteState) => HomeRouteState),
    options?: HomeRouteStateUpdateOptions,
  ) => void;
  /** The open folder's path in the app; null on the website and before a folder opens. */
  vaultRoot: string | null;
  /** The map's concepts, for the marks, the ring and the names in the list. */
  nodes: readonly KnowledgeGraphNode[];
  /** The in-app agent the dock runs, by the name the dock shows, or null when none is ready. */
  agentLabel: string | null;
  /** Opens the agent dock with Atlas's text about `folder` as the conversation's first message. */
  sendToAgent: (text: string, folder: string) => void;
  /** A press whose command failed: the screen says so, since nothing else on the lens changes. */
  onFailed: (error: unknown) => void;
  /** Whether a blocking surface (the create composer, a permission card) holds the keyboard. */
  keysBlocked: { createNodeOpen: boolean; agentAwaitingDecision: boolean };
}

export interface WorkaroundsLensWiring {
  open: boolean;
  toggle: () => void;
  /** The chip in the map's top row, null for none. */
  chip: WorkaroundsChip | null;
  /** Whether the View menu offers the lens: the app with a folder open. */
  offered: boolean;
  /** For `OntologyMap`: null draws the map as it is, a list dims every concept absent from it. */
  lensMarks: WorkaroundLensMark[] | null;
  /** For `OntologyMap`: the concept of the selected place, ringed on the map; null for none or a folder. */
  lensSelectedId: string | null;
  /** The lens's props while it is open. */
  lensProps: WorkaroundsLensProps | null;
  /**
   * A concept picked on the map while the lens is open: a counted one selects its place, as its rank
   * key does, and answers true; any other leaves the pick to the map.
   */
  selectConcept: (conceptId: string) => boolean;
}

/**
 * The workarounds lens on the map: `?lens=workarounds` beside the flat map, the count of the open
 * folder's repository, the chip, `W`, `1`-`5` and Escape, the marks the map draws, and the presses
 * the lens reports. Opening it from Hex or Neural switches to Flat, the only view that draws it.
 */
export function useWorkaroundsLens({
  routeLens,
  routePlaceId,
  pathShown,
  showingConcept,
  openConceptId,
  leaveConcept,
  setRouteState,
  vaultRoot,
  nodes,
  agentLabel,
  sendToAgent,
  onFailed,
  keysBlocked,
}: Options): WorkaroundsLensWiring {
  const navigate = useNavigate({ from: '/$locale' });
  const count = useWorkaroundsReport(vaultRoot);
  const { report, progress, recount } = count;
  const offered = vaultRoot !== null && count.failed === null;
  const open = routeLens === 'workarounds' && vaultRoot !== null;
  const { fixes, reload: reloadFixes } = useWorkaroundFixes(vaultRoot, open || report !== null);
  const fixLoop = useWorkaroundsFixLoop({ vaultRoot, agent: agentLabel, fixes, onFixesChanged: reloadFixes, onWorktreeGone: recount });
  const view = useMapView();
  const [shownWeek, setShownWeek] = useState<WorkaroundWeek | null>(null);
  // Chosen only while it is counted, so one a merge emptied holds neither the seat nor an Escape.
  const isCounted = routePlaceId !== null && (report?.places.some((place) => place.id === routePlaceId) || shownWeek?.byPlace[routePlaceId] !== undefined);
  const selectedPlaceId = open && isCounted ? routePlaceId : null;

  const [pathSeen, setPathSeen] = useState(pathShown);
  /** The path was opened over the lens, so Escape leaves it first. */
  const [pathInFront, setPathInFront] = useState(false);

  const [lensFor, setLensFor] = useState({ open, vaultRoot });
  if (lensFor.open !== open || lensFor.vaultRoot !== vaultRoot) {
    setLensFor({ open, vaultRoot });
    setShownWeek(null);
    setPathInFront(false);
  }
  const nodeByDocument = useMemo(() => nodesByDocument(nodes), [nodes]);
  /** A chosen place's concept is always on the map: choosing one leaves a view that hides it, and a path opened after it lets it go. */
  const selectPlace = useCallback((placeId: PlaceId | null) => {
    if (placeId && openConceptId !== null) leaveConcept();
    const conceptId = placeId ? conceptOf(placeId) : null;
    const node = conceptId ? nodeByDocument.get(conceptId) : undefined;
    // One write, so Back leaves the place in one press.
    setRouteState((current) => selectLensPlaceRouteState(node ? showingConcept(current, node.id) : current, placeId));
  }, [leaveConcept, nodeByDocument, openConceptId, setRouteState, showingConcept]);
  if (pathSeen !== pathShown) {
    setPathSeen(pathShown);
    setPathInFront(pathShown && open);
  }
  // A merge since the last count lowers it: opening the lens counts the checkout and lists Git's fixes again.
  const wasOpen = useRef(open);
  useEffect(() => {
    // A map that starts with the lens open has just asked for both.
    const opens = open && !wasOpen.current;
    wasOpen.current = open;
    if (!opens) return;
    recount();
    reloadFixes();
  }, [open, recount, reloadFixes]);

  const setLens = useCallback(
    (next: boolean) => setRouteState({ lens: next ? 'workarounds' : null }),
    [setRouteState],
  );

  const toggle = useCallback(() => {
    if (open) {
      setLens(false);
      return;
    }
    if (view !== 'flat') {
      armMapLayoutMorph();
      writeMapView('flat');
    }
    setLens(true);
  }, [open, setLens, view]);

  /*
   * An address that arrives with the lens on another view lands on Flat; picking Hex or Neural
   * while the lens is open closes it, since only Flat draws it.
   */
  const viewSeen = useRef<string | null>(null);
  useEffect(() => {
    const was = viewSeen.current;
    viewSeen.current = view;
    if (!open || view === 'flat') return;
    if (was === null || was === view) writeMapView('flat');
    else setLens(false);
  }, [open, view, setLens]);
  useEffect(() => {
    if (!open) viewSeen.current = null;
  }, [open]);

  const suppressed = shouldSuppressGlobalShortcuts(keysBlocked);
  useTypingShortcuts([
    {
      combo: { key: 'w' },
      disabled: suppressed || vaultRoot === null,
      onFire: toggle,
    },
    ...RANK_KEYS.map((key) => ({
      combo: { key },
      disabled: suppressed || !open,
      onFire: () => {
        const placeId = placeOfRank(report, Number(key));
        if (placeId) selectPlace(placeId);
      },
    })),
  ]);

  useEscapeLayer({
    open,
    onEscape: () => {
      if (pathInFront) return false;
      if (selectedPlaceId) selectPlace(null);
      else setLens(false);
      return true;
    },
  });

  const nowMarks = useMemo(() => marksOfReport(report), [report]);
  const [steps, setSteps] = useState<{ base: WorkaroundLensMark[] | null; marks: WorkaroundLensMark[] | null }>({ base: null, marks: null });
  if (steps.base !== nowMarks) setSteps({ base: nowMarks, marks: withSteps(nowMarks, steps.marks) });
  const weekMarks = useMemo(() => (shownWeek ? marksOfWeek(shownWeek) : null), [shownWeek]);
  const countedMarks = open ? (shownWeek ? weekMarks : steps.marks) : null;
  const lensMarks = useMemo(() => marksOnMap(countedMarks, nodeByDocument), [countedMarks, nodeByDocument]);

  const counting = progress === null ? (report === null && count.failed === null && vaultRoot !== null ? { week: 1 } : null) : { week: progress.kind === 'week' ? progress.index : 1 };
  const chip = vaultRoot === null ? null : chipOf(report, counting, fixes);

  const turnWait = useTurnWait(vaultRoot);
  const lensProps: WorkaroundsLensProps | null =
    open && vaultRoot !== null
      ? {
          report,
          progress,
          selectedPlaceId,
          onSelect: selectPlace,
          fixes,
          runs: fixLoop.runs,
          agentReady: agentLabel !== null,
          // The dock names an agent by its label and its reads as going to that agent's provider.
          agent: agentLabel ? { name: agentLabel, provider: agentLabel } : null,
          conceptName: (conceptId) => nodeByDocument.get(conceptId)?.name,
          onWeekShown: setShownWeek,
          onBack: () => setLens(false),
          onPutOnMap: (folder) => {
            workaroundMapFolderBrief(vaultRoot, folder).then((text) => sendToAgent(text, folder), onFailed);
          },
          // Each of these seats a fix's conversation, and the map opens the dock on it.
          onFix: (placeId, shape) => fixLoop.start(vaultRoot, placeId, shape),
          fixWaitsFor: turnWait?.waiting.includes('fix') ? turnWait.behind : null,
          onSendBack: fixLoop.sendBack,
          onStop: fixLoop.stop,
          onCheckAgain: fixLoop.checkAgain,
          onShowFix: fixLoop.show,
          deletions: fixLoop.deletions,
          onAskToDelete: fixLoop.onAskToDelete,
          onDelete: fixLoop.onDelete,
          onKeep: fixLoop.onKeep,
          onSetUpAgent: () => void navigate(AGENTS_CHAT_ADDRESS),
          onOpenAgents: () => void navigate(AGENTS_CHAT_ADDRESS),
        }
      : null;

  const selectConcept = useCallback(
    (conceptId: string) => {
      // While a path is shown a press on the map picks its ends.
      if (!open || pathShown) return false;
      const place = report?.places.find((entry) => entry.conceptId !== null && nodeByDocument.get(entry.conceptId)?.id === conceptId && entry.count > 0);
      if (!place) return false;
      selectPlace(place.id);
      return true;
    },
    [nodeByDocument, open, pathShown, report, selectPlace],
  );

  const selectedConcept = open && selectedPlaceId ? conceptOf(selectedPlaceId) : null;
  const lensSelectedId = selectedConcept ? (nodeByDocument.get(selectedConcept)?.id ?? null) : null;

  return { open, toggle, chip, offered, lensMarks, lensSelectedId, lensProps, selectConcept };
}
