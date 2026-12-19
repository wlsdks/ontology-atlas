import { useNavigate } from '@tanstack/react-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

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
  type WorkaroundShape,
  type WorkaroundWeek,
} from '@/shared/lib/workarounds';
import type { FixRunView, WorkaroundsLensProps } from '@/widgets/workarounds-lens';

import {
  chipOf,
  marksOfReport,
  marksOfWeek,
  placeOfRank,
  providerOfAgent,
  withSteps,
  type WorkaroundLensMark,
  type WorkaroundsChip,
} from '../../lib/workarounds/lens-marks';
import type { HomeRouteState } from '../route-state/url-state';
import type { HomeRouteStateUpdateOptions } from '../route-state/use-home-route-state';

/**
 * The fix loop the lens hands its presses to: it starts the worktree, runs the fixing conversation
 * in the agent dock there with Atlas's brief, has a fresh conversation run the check and asks Rust
 * for the verdict (`features/workarounds-fix`). Null while no loop is wired, so no fix starts.
 */
export interface WorkaroundsFixLoop {
  runs: readonly FixRunView[];
  start: (vaultRoot: string, placeId: PlaceId, shape: WorkaroundShape) => void;
  sendBack: (fixId: string, sentence: string) => void;
  stop: (fixId: string) => void;
  checkAgain: (fixId: string) => void;
  seeChange?: (fixId: string) => void;
}

const NO_RUNS: readonly FixRunView[] = [];
const RANK_KEYS = ['1', '2', '3', '4', '5'] as const;

interface Options {
  routeLens: HomeRouteState['lens'];
  setRouteState: (updater: Partial<HomeRouteState>, options?: HomeRouteStateUpdateOptions) => void;
  /** The open folder's path in the app; null on the website and before a folder opens. */
  vaultRoot: string | null;
  /** A concept's name on the map, for the list and the inspector. */
  conceptName: (conceptId: string) => string | undefined;
  /** The in-app agent the dock runs, or null when none is ready. */
  agentRuntime: { id: string; label: string } | null;
  /** Opens the agent dock with Atlas's text as the conversation's first message. */
  sendToAgent: (text: string) => void;
  fixLoop: WorkaroundsFixLoop | null;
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
  /** The lens's props while it is open. */
  lensProps: WorkaroundsLensProps | null;
}

/**
 * The workarounds lens on the map: `?lens=workarounds` beside the flat map, the count of the open
 * folder's repository, the chip, `W`, `1`-`5` and Escape, the marks the map draws, and the presses
 * the lens reports. Opening it from Hex or Neural switches to Flat, the only view that draws it.
 */
export function useWorkaroundsLens({
  routeLens,
  setRouteState,
  vaultRoot,
  conceptName,
  agentRuntime,
  sendToAgent,
  fixLoop,
  onFailed,
  keysBlocked,
}: Options): WorkaroundsLensWiring {
  const navigate = useNavigate({ from: '/$locale' });
  const count = useWorkaroundsReport(vaultRoot);
  const { report, progress, recount } = count;
  const offered = vaultRoot !== null && count.failed === null;
  const open = routeLens === 'workarounds' && vaultRoot !== null;
  const { fixes, reload: reloadFixes } = useWorkaroundFixes(vaultRoot, open || report !== null);
  const view = useMapView();
  const [selectedPlaceId, setSelectedPlaceId] = useState<PlaceId | null>(null);
  const [shownWeek, setShownWeek] = useState<WorkaroundWeek | null>(null);

  const [lensFor, setLensFor] = useState({ open, vaultRoot });
  if (lensFor.open !== open || lensFor.vaultRoot !== vaultRoot) {
    setLensFor({ open, vaultRoot });
    setSelectedPlaceId(null);
    setShownWeek(null);
  }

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
        if (placeId) setSelectedPlaceId(placeId);
      },
    })),
  ]);

  useEscapeLayer({
    open,
    onEscape: () => {
      if (selectedPlaceId) setSelectedPlaceId(null);
      else setLens(false);
      return true;
    },
  });

  const nowMarks = useMemo(() => marksOfReport(report), [report]);
  const [steps, setSteps] = useState<{ base: WorkaroundLensMark[] | null; marks: WorkaroundLensMark[] | null }>({ base: null, marks: null });
  if (steps.base !== nowMarks) setSteps({ base: nowMarks, marks: withSteps(nowMarks, steps.marks) });
  const weekMarks = useMemo(() => (shownWeek ? marksOfWeek(shownWeek) : null), [shownWeek]);
  const lensMarks = open ? (shownWeek ? weekMarks : steps.marks) : null;

  const runs = fixLoop?.runs ?? NO_RUNS;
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
          onSelect: setSelectedPlaceId,
          fixes,
          runs,
          agentReady: agentRuntime !== null && fixLoop !== null,
          agent: agentRuntime ? { name: agentRuntime.label, provider: providerOfAgent(agentRuntime.id, agentRuntime.label) } : null,
          conceptName,
          onWeekShown: setShownWeek,
          onBack: () => setLens(false),
          onPutOnMap: (folder) => {
            workaroundMapFolderBrief(vaultRoot, folder).then(sendToAgent, onFailed);
          },
          onFix: (placeId, shape) => fixLoop?.start(vaultRoot, placeId, shape),
          onSendBack: (fixId, sentence) => fixLoop?.sendBack(fixId, sentence),
          onStop: (fixId) => fixLoop?.stop(fixId),
          onCheckAgain: (fixId) => fixLoop?.checkAgain(fixId),
          onSeeChange: fixLoop?.seeChange,
          onDiscard: (fixId) => settle(discardWorkaroundFix(fixId)),
          onRemove: (fixId) => settle(removeWorkaroundFixWorktree(fixId)),
          onSetUpAgent: () => void navigate(AGENTS_CHAT_ADDRESS),
          onOpenAgents: () => void navigate(AGENTS_CHAT_ADDRESS),
        }
      : null;

  return { open, toggle, chip, offered, lensMarks, lensProps };
}
