import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

import { moruShownPreference, moruSizePreference, type MoruCorner } from '@/features/moru';
import { hideSeatedFix } from '@/features/workarounds-fix';
import { modalStands } from '@/shared/lib/overlays/escape-layers';
import { isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useAppTalk, useIsTalkPieceHere, useTalkTold, type PanelMove } from '@/widgets/agent-talk-panel';
import { tellMapRoomMoves } from '@/widgets/ontology-map';

import type { useTopologyAgentOrchestration } from '../agent/use-topology-agent-orchestration';
import { followPanel } from './follow-panel';

/** Under the notifications, his right edge and theirs in one line. A concept's panel starts on the line he stands on. */
const UNDER_THE_ROW: MoruCorner = { right: 24, line: 106, place: 'map' };
/** Where a concept's, a relation's or a form's panel starts at the map's right. */
const RIGHT_PANEL_TOP_VAR = '--topology-node-popover-top';
/** The largest of him stands this much lower, and the panel starts there. */
const LARGE_STANDS_AT = 136;

interface MoruOfMapSources {
  isPanelOpen: boolean;
  /** The map's own controls are drawn once the last folder is known. */
  restoreKnown: boolean;
  vaultStatus: string;
  agentDockTouchedRef: RefObject<boolean>;
  topologyAgentOrchestration: Pick<ReturnType<typeof useTopologyAgentOrchestration>, 'showTalk' | 'hideTalk'>;
}

/** The map's part in Moru and the panel he stands for: how it opens there, and what moves with it. */
export function useMoruOfMap({ isPanelOpen, restoreKnown, vaultStatus, agentDockTouchedRef, topologyAgentOrchestration }: MoruOfMapSources) {
  const { screens } = useAppTalk();
  const { showTalk, hideTalk } = topologyAgentOrchestration;
  const isShown = moruShownPreference.use();
  const isInApp = isTauriVaultRuntime();
  const isPieceHere = useIsTalkPieceHere();
  const pageRef = useRef<HTMLElement | null>(null);
  const { facts, own: ownTalk, wasMoruSentOff } = useTalkTold();

  const toggle = useCallback(() => {
    agentDockTouchedRef.current = true;
    // He stands for the app's own talk: a fix's leaves the seat, whichever way it opens or hides.
    hideSeatedFix();
    if (isPanelOpen) hideTalk();
    else showTalk();
  }, [agentDockTouchedRef, hideTalk, isPanelOpen, showTalk]);
  const press = useCallback(() => screens.press('flies'), [screens]);
  const toggleByKey = useCallback(() => {
    if (!modalStands()) screens.press('turns');
  }, [screens]);
  const onPanelMoves = useCallback((move: PanelMove) => {
    if (pageRef.current) followPanel(pageRef.current, move);
  }, []);
  // The panel tells its own movement. Hidden or opened before its code has come, it cannot yet.
  useLayoutEffect(() => {
    if (!isPieceHere) tellMapRoomMoves({ durationMs: 0 });
  }, [isPanelOpen, isPieceHere]);

  const isLarge = moruSizePreference.use() === 'large';
  const rightPanelTop = isInApp ? (isShown && isLarge ? LARGE_STANDS_AT : UNDER_THE_ROW.line) : null;
  useLayoutEffect(() => {
    if (rightPanelTop === null) return undefined;
    const { style } = document.documentElement;
    style.setProperty(RIGHT_PANEL_TOP_VAR, `calc(${rightPanelTop}px / var(--topology-ui-scale-factor))`);
    return () => void style.removeProperty(RIGHT_PANEL_TOP_VAR);
  }, [rightPanelTop]);

  return {
    pageRef, facts, ownTalk, wasSentOff: wasMoruSentOff, press, toggle, toggleByKey, onPanelMoves,
    mayStand: restoreKnown, arrival: vaultStatus, corner: UNDER_THE_ROW, isInApp, isHere: isInApp && isShown && restoreKnown && isPieceHere, isOff: isInApp && !isShown,
  };
}
