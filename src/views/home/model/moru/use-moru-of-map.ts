import { useCallback, useRef, type RefObject } from 'react';

import { moruShownPreference } from '@/features/moru';
import { hideSeatedFix } from '@/features/workarounds-fix';
import { modalStands } from '@/shared/lib/overlays/escape-layers';
import { isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useAppTalk, useIsTalkPieceHere, useTalkTold, type PanelMove } from '@/widgets/acp-chat-panel';

import type { useTopologyAgentOrchestration } from '../agent/use-topology-agent-orchestration';
import { followPanel } from './follow-panel';

interface MoruOfMapSources {
  isPanelOpen: boolean;
  /** The map's own controls are drawn once the last folder is known. */
  restoreKnown: boolean;
  vaultStatus: string;
  agentDockTouchedRef: RefObject<boolean>;
  topologyAgentOrchestration: Pick<ReturnType<typeof useTopologyAgentOrchestration>, 'openVaultAgent' | 'closeVaultAgent'>;
}

/** The map's part in Moru and the panel he stands for: how it opens there, and what moves with it. */
export function useMoruOfMap({ isPanelOpen, restoreKnown, vaultStatus, agentDockTouchedRef, topologyAgentOrchestration }: MoruOfMapSources) {
  const { screens } = useAppTalk();
  const { openVaultAgent, closeVaultAgent } = topologyAgentOrchestration;
  const isShown = moruShownPreference.use();
  const isInApp = isTauriVaultRuntime();
  const isPieceHere = useIsTalkPieceHere();
  const pageRef = useRef<HTMLElement | null>(null);
  const { facts, own: ownTalk, wasMoruSentOff } = useTalkTold();

  const toggle = useCallback(() => {
    agentDockTouchedRef.current = true;
    // He stands for the app's own talk: a fix's leaves the seat, whichever way it opens or hides.
    hideSeatedFix();
    if (isPanelOpen) closeVaultAgent();
    else openVaultAgent();
  }, [agentDockTouchedRef, closeVaultAgent, isPanelOpen, openVaultAgent]);
  const press = useCallback(() => screens.press('flies'), [screens]);
  const toggleByKey = useCallback(() => {
    if (!modalStands()) screens.press('turns');
  }, [screens]);
  const onPanelMoves = useCallback((move: PanelMove) => {
    if (pageRef.current) followPanel(pageRef.current, move);
  }, []);

  return {
    pageRef, facts, ownTalk, wasSentOff: wasMoruSentOff, press, toggle, toggleByKey, onPanelMoves,
    mayStand: restoreKnown, arrival: vaultStatus, isHere: isInApp && isShown && restoreKnown && isPieceHere, isOff: isInApp && !isShown,
  };
}
