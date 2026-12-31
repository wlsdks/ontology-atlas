import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useAskedMap, useLocalVaultState } from '@/entities/vault-session';
import { useCodeRepository } from '@/features/harness-report';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useTypingShortcuts } from '@/shared/lib/keyboard/use-typing-shortcut';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { useTicketsOutsideScope } from '@/shared/lib/tickets/use-tickets-outside-scope';
import { useTicketsStamp } from '@/shared/lib/tickets/use-tickets-stamp';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import type { MapLensLine } from '@/widgets/ontology-map';

import { shouldSuppressGlobalShortcuts } from '../../lib/keyboard/blocking-surface';
import { useLensOnFlat } from '../map-canvas/use-lens-on-flat';
import type { HomeRouteState } from '../route-state/url-state';
import type { HomeRouteStateUpdateOptions } from '../route-state/use-home-route-state';
import { createLensSight, type LensSightStore } from './lens-sight';
import { choiceOf, NO_CHOICE, otherStand, placedLines, placedRow, type Choice, type NodeOfDocument, type OutsideStand, type PlacedRow } from './lens-stand';
import { lineOnDisc } from './stand-note';

const NUMBER_KEYS = ['1', '2', '3', '4', '5'] as const;
const VIEW_BUTTON = '[data-testid="topology-view-3d"]';

interface Options {
  routeLens: HomeRouteState['lens'];
  /** The chosen line on the address, so Back, the menu and a relaunch return to it. */
  routeLine: string | null;
  /** The map shows one path alone, which Escape leaves first. */
  isPathShown: boolean;
  /** The concept whose card is open: Escape lets it go before the lens. */
  openConceptId: string | null;
  setRouteState: (updater: Partial<HomeRouteState>, options?: HomeRouteStateUpdateOptions) => void;
  /** The open folder's path in the app; null on the website and before a folder opens. */
  vaultRoot: string | null;
  nodeByDocument: NodeOfDocument;
  keysBlocked: { createNodeOpen: boolean; agentAwaitingDecision: boolean };
}

/** The list while the lens is open. */
export interface OutsidePanel {
  stand: OutsideStand;
  isStale: boolean;
  isForOneLine: boolean;
  sight: LensSightStore;
  onChoose: (key: string) => void;
  onAgain: () => void;
  onAllow: () => void;
  onClose: () => void;
}

/** What `OntologyMap` is given; nothing of it is there while no line can be drawn, and the map stays as it is. */
export interface OutsideOnMap {
  lines: readonly MapLensLine[];
  chosen: MapLensLine | null;
  ask: string;
  fit: readonly string[] | null;
  sight: LensSightStore;
  lineOf: (key: string | null) => MapLensLine | null;
  onPress: (line: MapLensLine) => void;
  onPoint: (line: MapLensLine | null) => void;
  onStands: (stands: ReadonlyMap<string, string>) => void;
}

export interface OutsideLensWiring {
  isOpen: boolean;
  /** Whether the View menu offers the lens: the app with a folder open. */
  isOffered: boolean;
  toggle: () => void;
  panel: OutsidePanel | null;
  onMap: OutsideOnMap | null;
  /** A concept pressed on the map: an end of a line chooses it and answers true; any other press is the map's own. */
  selectConcept: (conceptId: string) => boolean;
}

/** What the camera was asked for last: all lines on opening, then each line a person chose. */
interface Asked {
  ask: string;
  fit: readonly string[] | null;
}

const ALL_LINES: Asked = { ask: 'outside', fit: null };

/**
 * The scopes tickets often went beyond, on the map: `?lens=outside`, one line chosen by `line`, the
 * question Tickets asks too, `1`-`5` and Escape. Closed it asks nothing and gives the map nothing.
 */
export function useOutsideLens({ routeLens, routeLine, isPathShown, openConceptId, setRouteState, vaultRoot, nodeByDocument, keysBlocked }: Options): OutsideLensWiring {
  const isOpen = routeLens === 'outside' && vaultRoot !== null;
  const outside = useAnswer(isOpen);
  const { repository, scope } = outside;
  const { goneProject } = repository;
  const [sight] = useState(createLensSight);

  const [held, setHeld] = useState<Choice>(NO_CHOICE);
  const { last } = scope;
  const lines = useMemo(() => (isOpen && goneProject === null ? placedLines(last, nodeByDocument) : null), [isOpen, goneProject, last, nodeByDocument]);
  const choice = !isOpen ? NO_CHOICE : lines ? choiceOf(lines, routeLine, held) : held;
  if (choice.chosen !== held.chosen || choice.weaker !== held.weaker) setHeld(choice);
  const weaker = useMemo(() => {
    const line = lines?.weaker.find(({ key }) => key === choice.weaker);
    return line ? placedRow(line, nodeByDocument) : null;
  }, [lines, choice.weaker, nodeByDocument]);
  const chosen = lines === null ? null : ([...lines.rows, weaker].find((row) => row?.line.key === choice.chosen) ?? null);
  const [isForOneLine, setForOneLine] = useState(isOpen && routeLine !== null);
  const [wasOpen, setWasOpen] = useState(isOpen);
  if (wasOpen !== isOpen) {
    setWasOpen(isOpen);
    setForOneLine(isOpen && routeLine !== null);
  }

  const drawn = useMemo(() => [...(lines?.rows ?? []), weaker].filter(isDrawnRow), [lines, weaker]);
  // The map forgets what the pointer was on as lines are handed to it.
  useEffect(() => sight.set({ pointedOnMap: null }), [drawn, sight]);
  const [asked, setAsked] = useState<Asked | null>(null);
  const isAskedFor = chosen !== null && chosen.line.key === routeLine && chosen.mapLine !== null;
  const nextAsked = drawn.length === 0 ? (isOpen ? asked : null) : isAskedFor ? askOf(chosen) : (asked ?? ALL_LINES);
  if (nextAsked?.ask !== asked?.ask) setAsked(nextAsked);

  const stand: OutsideStand = lines && chosen ? { kind: 'lines', told: lines.told, rows: lines.rows, weaker, chosen } : otherStand(scope, goneProject);
  const isLineGone = isOpen && (stand.kind === 'lines' || stand.kind === 'told') && routeLine !== null && chosen?.line.key !== routeLine;
  useEffect(() => {
    if (isLineGone) setRouteState({ lensLine: null }, { replace: true });
  }, [isLineGone, setRouteState]);
  useEffect(() => {
    if (!isOpen) sight.clear();
  }, [isOpen, sight]);

  const close = useCallback(() => setRouteState({ lens: null }), [setRouteState]);
  const focus = useFocusIntent();
  const closeToView = () => {
    close();
    focus.focus(() => document.querySelector<HTMLElement>(VIEW_BUTTON));
  };
  const showFlat = useLensOnFlat(isOpen, close);
  const toggle = useCallback(() => {
    if (isOpen) return close();
    showFlat();
    setRouteState({ lens: 'outside' });
  }, [close, isOpen, setRouteState, showFlat]);
  const chosenKey = chosen?.line.key ?? null;
  const choose = useCallback((key: string) => {
    if (key !== chosenKey) setRouteState({ lensLine: key }, { replace: true });
  }, [chosenKey, setRouteState]);

  const isSuppressed = shouldSuppressGlobalShortcuts(keysBlocked) || !isOpen;
  useTypingShortcuts(NUMBER_KEYS.map((key, at) => ({
    combo: { key },
    disabled: isSuppressed,
    onFire: () => {
      const row = lines?.rows[at];
      if (row) choose(row.line.key);
    },
  })));
  useEscapeLayer({
    open: isOpen,
    onEscape: () => {
      if (isPathShown || openConceptId !== null) return false;
      closeToView();
      return true;
    },
  });

  const selectConcept = useCallback((conceptId: string) => {
    // While a path is shown a press on the map picks its ends.
    if (isPathShown || chosenKey === null) return false;
    const key = lineOnDisc(drawn, chosenKey, conceptId, sight.get().stands);
    if (key === null) return false;
    choose(key);
    return true;
  }, [choose, chosenKey, drawn, isPathShown, sight]);

  const shownAsk = nextAsked ?? ALL_LINES;
  const onMap = useMemo((): OutsideOnMap | null => {
    if (drawn.length === 0) return null;
    const keyOf = (line: MapLensLine | null) => (line === null ? null : (drawn.find(({ mapLine }) => isSameLine(mapLine, line))?.line.key ?? null));
    return {
      lines: drawn.map(({ mapLine }) => mapLine),
      chosen: chosen && (chosen.mapLine ?? undrawnLine(chosen)),
      ask: shownAsk.ask,
      fit: shownAsk.fit,
      sight,
      lineOf: (key) => (key === null ? null : (drawn.find(({ line }) => line.key === key)?.mapLine ?? null)),
      onPress: (line) => {
        const key = keyOf(line);
        if (key !== null) choose(key);
      },
      onPoint: (line) => sight.set({ pointedOnMap: keyOf(line) }),
      onStands: (stands) => sight.set({ stands }),
    };
  }, [choose, chosen, drawn, shownAsk.ask, shownAsk.fit, sight]);

  const readAgain = () => {
    repository.readAgain();
    scope.askAgain();
  };
  const pickerTitle = useTranslations('codeFolder')('pickerTitle');
  const panel: OutsidePanel | null = isOpen
    ? {
        stand,
        isStale: scope.isStale,
        isForOneLine,
        sight,
        onChoose: choose,
        onAgain: readAgain,
        onAllow: () => void pickTauriSourceDirectory(pickerTitle).then((picked) => picked && readAgain()),
        onClose: closeToView,
      }
    : null;
  return { isOpen, isOffered: vaultRoot !== null, toggle, panel, onMap, selectConcept };
}

type DrawnRow = PlacedRow & { mapLine: MapLensLine };
/** The map keeps the lines of an answer that was repeated, so a line it names is another object than ours. */
const isSameLine = (one: MapLensLine, other: MapLensLine) => one.from === other.from && one.to === other.to && one.number === other.number;
const isDrawnRow = (row: PlacedRow | null): row is DrawnRow => row !== null && row.mapLine !== null;

/** A chosen line the map cannot draw: named by its place, which no line begins at, so that every drawn one rests behind it. */
const undrawnLine = ({ line }: PlacedRow): MapLensLine => ({ from: line.key, to: null, number: line.number as MapLensLine['number'] });

const askOf = ({ line, mapLine }: PlacedRow): Asked => ({ ask: `outside ${line.key}`, fit: [mapLine!.from, mapLine!.to].filter((end) => end !== null) });

/** The answer Tickets shows too, asked only while the lens is open. */
function useAnswer(isOpen: boolean) {
  const repository = useCodeRepository(isOpen);
  const map = useAskedMap();
  const isMapOpening = useLocalVaultState('status').status === 'opening';
  const stamp = useTicketsStamp(repository.root);
  const isWaiting = repository.root === null || stamp === undefined;
  const scope = useTicketsOutsideScope(repository.root ?? '', map === null && isMapOpening ? undefined : map, isWaiting ? null : stamp);
  return { repository, scope };
}
