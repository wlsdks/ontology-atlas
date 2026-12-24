import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { useWorkaroundFixes, useWorkaroundsReport } from '@/entities/workarounds';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { shouldSuppressGlobalShortcuts } from '../../lib/keyboard/blocking-surface';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { armMapLayoutMorph } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { useMapView, writeMapView } from '@/shared/lib/preferences/map-view-preferences';
import {
  discardWorkaroundFix,
  removeWorkaroundFixWorktree,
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
import type { HomeRouteState } from '../route-state/url-state';
import type { HomeRouteStateUpdateOptions } from '../route-state/use-home-route-state';

const RANK_KEYS = ['1', '2', '3', '4', '5'] as const;

interface Options {
  routeLens: HomeRouteState['lens'];
  /** Whether the map shows one path alone. */
  pathShown: boolean;
  /** Leaves whatever view would keep a concept off the map. */
  showConcept: (nodeId: string) => void;
  /** The concept whose card is open; the card and a place's details stand in one seat, so the last chosen has it. */
  openConceptId: string | null;
  closeConcept: () => void;
  setRouteState: (updater: Partial<HomeRouteState>, options?: HomeRouteStateUpdateOptions) => void;
  /** The open folder's path in the app; null on the website and before a folder opens. */
  vaultRoot: string | null;
  /** The map's concepts, for the marks, the ring and the names in the list. */
  nodes: readonly KnowledgeGraphNode[];
  /** The in-app agent the dock runs, by the name the dock shows, or null when none is ready. */
  agentLabel: string | null;
  /** Opens the agent dock with Atlas's text about `folder` as the conversation's first message. */
  sendToAgent: (text: string, folder: string) => void;
  /** Opens the agent dock on a fix's conversation already seated in it. */
  openDock: () => void;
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
  pathShown,
  showConcept,
  openConceptId,
  closeConcept,
  setRouteState,
  vaultRoot,
  nodes,
  agentLabel,
  sendToAgent,
  openDock,
  onFailed,
  keysBlocked,
}: Options): WorkaroundsLensWiring {
  const navigate = useNavigate({ from: '/$locale' });
  const count = useWorkaroundsReport(vaultRoot);
  const { report, progress, recount } = count;
  const offered = vaultRoot !== null && count.failed === null;
  const open = routeLens === 'workarounds' && vaultRoot !== null;
  const { fixes, reload: reloadFixes } = useWorkaroundFixes(vaultRoot, open || report !== null);
  const fixLoop = useWorkaroundsFixLoop({ agent: agentLabel, fixes, onFixesChanged: reloadFixes });
  const view = useMapView();
  const [selectedPlaceId, setSelectedPlaceId] = useState<PlaceId | null>(null);
  const [shownWeek, setShownWeek] = useState<WorkaroundWeek | null>(null);

  const [conceptSeen, setConceptSeen] = useState(openConceptId);
  if (conceptSeen !== openConceptId) {
    setConceptSeen(openConceptId);
    if (openConceptId !== null) setSelectedPlaceId(null);
  }
  const [pathSeen, setPathSeen] = useState(pathShown);
  /** The path was opened over the lens, so Escape leaves it first. */
  const [pathInFront, setPathInFront] = useState(false);

  const [lensFor, setLensFor] = useState({ open, vaultRoot });
  if (lensFor.open !== open || lensFor.vaultRoot !== vaultRoot) {
    setLensFor({ open, vaultRoot });
    setSelectedPlaceId(null);
    setShownWeek(null);
    setPathInFront(false);
  }
  const nodeByDocument = useMemo(() => nodesByDocument(nodes), [nodes]);
  /** A chosen place's concept is always on the map: choosing one leaves a view that hides it, and a path opened after it lets it go. */
  const selectPlace = useCallback((placeId: PlaceId | null) => {
    setSelectedPlaceId(placeId);
    if (placeId && openConceptId !== null) closeConcept();
    const conceptId = placeId ? conceptOf(placeId) : null;
    const node = conceptId ? nodeByDocument.get(conceptId) : undefined;
    if (node) showConcept(node.id);
  }, [closeConcept, nodeByDocument, openConceptId, showConcept]);
  if (pathSeen !== pathShown) {
    setPathSeen(pathShown);
    setPathInFront(pathShown && open);
    if (pathShown) setSelectedPlaceId(null);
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
      if (selectedPlaceId) setSelectedPlaceId(null);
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

  /** A fix's worktree went: Git lists the fixes again and the count follows the checkout. */
  const settle = useCallback(
    (change: Promise<void>) => {
      change.then(
        () => {
          reloadFixes();
          recount();
        },
        (error: unknown) => {
          reloadFixes();
          onFailed(error);
        },
      );
    },
    [onFailed, recount, reloadFixes],
  );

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
          onSendBack: fixLoop.sendBack,
          onStop: fixLoop.stop,
          onCheckAgain: fixLoop.checkAgain,
          onShowFix: (fixId) => {
            fixLoop.show(fixId);
            openDock();
          },
          onDiscard: (fixId) => {
            fixLoop.forget(fixId);
            settle(discardWorkaroundFix(fixId));
          },
          onRemove: (fixId) => {
            fixLoop.forget(fixId);
            settle(removeWorkaroundFixWorktree(fixId));
          },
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
      setSelectedPlaceId(place.id);
      if (openConceptId !== null) closeConcept();
      return true;
    },
    [closeConcept, nodeByDocument, open, openConceptId, pathShown, report],
  );

  const selectedConcept = open && selectedPlaceId ? conceptOf(selectedPlaceId) : null;
  const lensSelectedId = selectedConcept ? (nodeByDocument.get(selectedConcept)?.id ?? null) : null;

  return { open, toggle, chip, offered, lensMarks, lensSelectedId, lensProps, selectConcept };
}
