import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { MoruFace, moruShownPreference } from '@/features/moru';
import { hideSeatedFix, useIsFixSeated } from '@/features/workarounds-fix';
import { moruHere } from '@/shared/lib/agent-chat/moru-here';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { modalStands } from '@/shared/lib/overlays/escape-layers';
import { useLatestRef } from '@/shared/lib/use-latest-ref';
import { isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { AgentDockHost } from '@/shared/ui/agent-dock/agent-connection-identity';

import type { useTopologyAgentActivity } from '../agent/use-topology-agent-activity';
import type { useTopologyAgentOrchestration } from '../agent/use-topology-agent-orchestration';
import { moruTold } from './moru-told';
import { useDockMove, type DockPress, type MoruInHand } from './use-dock-move';
import { useMoruTalk } from './use-moru-talk';

interface MoruOnMapSources {
  isPanelOpen: boolean;
  dockWidth: number;
  /** The map's own controls are drawn once the last folder is known. */
  restoreKnown: boolean;
  vaultStatus: string;
  folder: string | null;
  nodes: readonly KnowledgeGraphNode[] | null | undefined;
  agentDockTouchedRef: RefObject<boolean>;
  topologyAgentOrchestration: Pick<ReturnType<typeof useTopologyAgentOrchestration>, 'openVaultAgent' | 'closeVaultAgent' | 'builtInAtWork' | 'keyChatOpen'>;
  topologyAgentActivity: Pick<ReturnType<typeof useTopologyAgentActivity>, 'acpLiveWork'>;
}

/** The map's talk panel and Moru, who stands for it: one state between them, and one movement. */
export function useMoruOnMap({ isPanelOpen, dockWidth, restoreKnown, vaultStatus, folder, nodes, agentDockTouchedRef, topologyAgentOrchestration, topologyAgentActivity }: MoruOnMapSources) {
  const t = useTranslations('moru');
  const { openVaultAgent, closeVaultAgent, builtInAtWork, keyChatOpen } = topologyAgentOrchestration;
  const isShown = moruShownPreference.use();
  const isInApp = isTauriVaultRuntime();
  const isHere = isInApp && isShown && restoreKnown;
  const pageRef = useRef<HTMLElement | null>(null);
  const moruRef = useRef<MoruInHand | null>(null);
  const isFixSeated = useIsFixSeated();
  const drawnTalk = !isPanelOpen || isFixSeated ? null : keyChatOpen ? 'builtIn' : 'coding';
  const talk = useMoruTalk({ folder, nodes, liveWork: topologyAgentActivity.acpLiveWork, isBuiltInAtWork: builtInAtWork, drawnTalk });
  const agent = topologyAgentActivity.acpLiveWork?.rawAgentName ?? null;
  const isAtWork = topologyAgentActivity.acpLiveWork !== null || talk.facts.working !== null;
  const { lastEndMs } = useSyncExternalStore(moruTold.subscribe, moruTold.read, moruTold.readServer);
  const ownTalk = useMemo(() => ({ isAtWork, agent, lastEndMs }), [isAtWork, agent, lastEndMs]);
  const pressedAs = useDockMove({ pageRef, isOpen: isPanelOpen, dockWidth, moruRef });

  const toggle = useCallback((press: DockPress) => {
    agentDockTouchedRef.current = true;
    pressedAs(press);
    // He stands for the map's own talk: a fix's leaves the seat, whichever way it opens or hides.
    hideSeatedFix();
    if (isPanelOpen) closeVaultAgent();
    else openVaultAgent();
  }, [agentDockTouchedRef, closeVaultAgent, isPanelOpen, openVaultAgent, pressedAs]);
  // The panel's kept conversation holds the header it was given, so what it calls stays one function.
  const toggleRef = useLatestRef(toggle);
  const press = useCallback(() => toggleRef.current('flies'), [toggleRef]);
  const toggleByKey = useCallback(() => {
    if (!modalStands()) toggleRef.current('turns');
  }, [toggleRef]);
  const [wasTakenOff, setTakenOff] = useState(false);
  const takenOff = useCallback(() => setTakenOff(true), []);

  useEffect(() => {
    moruHere.tell(isHere);
    return () => moruHere.tell(false);
  }, [isHere]);

  const host = useMemo<AgentDockHost | null>(
    () => (isHere ? { name: t('name'), face: <MoruFace face="portrait" />, note: t('runs'), foldLabel: `${t('hide')} ${commandKey()}J`, onFold: press } : null),
    [isHere, press, t],
  );
  return { pageRef, moruRef, talk, ownTalk, host, press, toggleByKey, takenOff, wasTakenOff, isHere, isOff: isInApp && !isShown, arrival: vaultStatus };
}
