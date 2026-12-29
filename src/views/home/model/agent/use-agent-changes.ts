import { useCallback, useMemo, useState } from 'react';

import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { useAgentActivityFeed, type AgentActivityFeed, type AgentLiveWorkInput } from '@/features/agent-activity';
import { isFixConversation } from '@/features/workarounds-fix';
import { armMapLayoutMorph } from '@/shared/lib/map-canvas/map-layout-morph-store';
import { useEscapeLayer } from '@/shared/lib/overlays/escape-layers';
import { useMapView, writeMapView } from '@/shared/lib/preferences/map-view-preferences';
import { useWorkingConversation } from '@/widgets/agent-talk-panel';
import { marksOfTurn } from '../../lib/agent/change-names';
import { nodesByDocument, type WorkaroundLensMark } from '../../lib/workarounds/lens-marks';
import type { useMoruOfMap } from '../moru/use-moru-of-map';
import type { HomeRouteState } from '../route-state/url-state';

interface Shown {
  folder: string | null;
  isOpen: boolean;
  turnId: string | null;
}

const closedOn = (folder: string | null): Shown => ({ folder, isOpen: false, turnId: null });

export interface AgentChangesPanelState {
  isOpen: boolean;
  /** The turn whose changes the map lights, or null. */
  turnId: string | null;
  toggle: () => void;
  close: () => void;
  chooseTurn: (id: string | null) => void;
}

/**
 * The agent changes take the concept list's seat at the map's left, where the workarounds lens
 * stands too: opening one closes the other, and another folder starts closed.
 */
export function useAgentChangesPanel({ folder, routeLens, setRouteState }: {
  folder: string | null;
  routeLens: HomeRouteState['lens'];
  setRouteState: (updater: Partial<HomeRouteState>) => void;
}): AgentChangesPanelState {
  const [shown, setShown] = useState(() => closedOn(folder));
  const [lensSeen, setLensSeen] = useState(routeLens);
  const lensOpened = lensSeen !== routeLens && routeLens !== null;
  if (lensSeen !== routeLens) setLensSeen(routeLens);
  if (shown.folder !== folder || (lensOpened && shown.isOpen)) setShown(closedOn(folder));
  const isOpen = shown.isOpen && shown.folder === folder && routeLens === null;

  // The chosen turn stays until the panel has faded out.
  const close = useCallback(() => setShown((current) => ({ ...current, isOpen: false })), []);
  const toggle = useCallback(() => {
    if (isOpen) {
      close();
      return;
    }
    if (routeLens !== null) setRouteState({ lens: null });
    setShown({ folder, isOpen: true, turnId: null });
  }, [close, folder, isOpen, routeLens, setRouteState]);
  const chooseTurn = useCallback((turnId: string | null) => setShown((current) => ({ ...current, turnId })), []);
  return useMemo(() => ({ isOpen, turnId: shown.turnId, toggle, close, chooseTurn }), [chooseTurn, close, isOpen, shown.turnId, toggle]);
}

type MoruOfMap = Pick<ReturnType<typeof useMoruOfMap>, 'isHere' | 'ownTalk'>;

export interface AgentChangesWiring extends AgentChangesPanelState {
  feed: AgentActivityFeed;
  /** Whether the map has anything of agents to show, and so its chip. */
  isOffered: boolean;
  /** This app's own talk while Moru tells of it, so the status beside him does not. */
  toldElsewhere: MoruOfMap['ownTalk'] | null;
  keptAtWork: string | null;
  marks: WorkaroundLensMark[] | null;
}

/** One reading of the folder's agent records for the live status, the chip, the panel and the map's light. */
export function useAgentChanges({ panel, folder, liveWork, moru, nodes, openConceptId }: {
  panel: AgentChangesPanelState;
  folder: string | null;
  liveWork: AgentLiveWorkInput | null;
  moru: MoruOfMap;
  nodes: readonly KnowledgeGraphNode[];
  /** The concept whose card is open: Escape lets it go before the panel. */
  openConceptId: string | null;
}): AgentChangesWiring {
  const keptAtWork = useWorkingConversation(folder);
  // Moru tells of the map's own talk alone; a fix at work and an agent outside are the status's.
  const toldElsewhere = moru.isHere && !isFixConversation(keptAtWork) ? moru.ownTalk : null;
  const feed = useAgentActivityFeed(liveWork, toldElsewhere !== null);
  const { changes, changesEnabled, gaps } = feed;
  const isOffered = changesEnabled && (changes.waiting !== null || changes.rows.length > 0 || gaps.length > 0);
  const isOpen = panel.isOpen && isOffered;

  useEscapeLayer({
    open: isOpen,
    onEscape: () => {
      if (openConceptId !== null) return false;
      panel.close();
      return true;
    },
  });

  const view = useMapView();
  const { chooseTurn: keepTurn } = panel;
  const chooseTurn = useCallback((id: string | null) => {
    // Only the flat map draws the light.
    if (id !== null && view !== 'flat') {
      armMapLayoutMorph();
      writeMapView('flat');
    }
    keepTurn(id);
  }, [keepTurn, view]);

  const nodeByDocument = useMemo(() => nodesByDocument(nodes), [nodes]);
  const chosen = isOpen ? changes.rows.find(({ id }) => id === panel.turnId) : undefined;
  const lit = chosen?.kind === 'turn' && view === 'flat' ? chosen.concepts : null;
  // The rows are derived again with each poll; the light changes only with what it says.
  const said = JSON.stringify(lit);
  const marks = useMemo(() => {
    const concepts = JSON.parse(said) as typeof lit;
    return concepts && marksOfTurn(concepts, (slug) => nodeByDocument.get(slug)?.id);
  }, [nodeByDocument, said]);

  return { ...panel, isOpen, chooseTurn, feed, isOffered, toldElsewhere, keptAtWork, marks };
}
