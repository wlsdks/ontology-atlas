import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { MoruFace, moruShownPreference, type MoruTalk } from '@/features/moru';
import { moruHere } from '@/shared/lib/agent-chat/moru-here';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { isTauriVaultRuntime } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import type { AgentDockHost } from '@/shared/ui/agent-dock/agent-connection-identity';
import { agentChatDoor, type TalkScreens, type TalkView } from '@/widgets/acp-chat-panel';

import { moruTold } from './moru-told';
import { useMoruTalk } from './use-moru-talk';
import { usePanelMove, type MoruInHand } from './use-panel-move';

export interface MoruOfTheTalk {
  moruRef: RefObject<MoruInHand | null>;
  talk: MoruTalk;
  /** Whom the panel folds into; null while he is off. */
  host: AgentDockHost | null;
  isHere: boolean;
  press: () => void;
  sentOff: () => void;
}

/** The app's talk panel and Moru, who stands for it: one state between them, and one movement. */
export function useMoru({ view, isOnShow, screens }: { view: TalkView; isOnShow: boolean; screens: TalkScreens }): MoruOfTheTalk {
  const t = useTranslations('moru');
  const { offer, doors, runtimes } = view;
  const { folder, nodes, liveWork, isBuiltInAtWork, isPanelOpen } = offer;
  const standsForIt = moruShownPreference.use() && isTauriVaultRuntime() && offer.moru.mayStand;
  const isHere = standsForIt && isOnShow;
  const moruRef = useRef<MoruInHand | null>(null);
  const { key: isBuiltInDrawn } = agentChatDoor({
    hasRuntime: offer.usesRuntime, runtimeOpen: doors.acpChatOpen, keyOpen: doors.vaultAgentOpen, hasAskIntent: Boolean(offer.askPrefill),
  });
  const drawnTalk = !isOnShow || !isPanelOpen || offer.own ? null : isBuiltInDrawn ? 'builtIn' : 'coding';
  const talk = useMoruTalk({ folder, nodes, liveWork, isBuiltInAtWork, drawnTalk });
  const { lastEndMs } = useSyncExternalStore(moruTold.subscribe, moruTold.read, moruTold.readServer);
  usePanelMove({ screens, isOnShow, isOpen: isPanelOpen, width: runtimes.chatWidth.width, moruRef, onMoves: offer.onPanelMoves });

  const [wasMoruSentOff, setSentOff] = useState(false);
  const sentOff = useCallback(() => setSentOff(true), []);
  const { facts } = talk;
  const isAtWork = liveWork !== null || facts.working !== null;
  const agent = liveWork?.rawAgentName ?? null;
  useEffect(() => {
    screens.tell({ facts, own: { isAtWork, agent, lastEndMs }, wasMoruSentOff });
  }, [agent, facts, isAtWork, lastEndMs, screens, wasMoruSentOff]);

  useEffect(() => {
    moruHere.tell(isHere);
    return () => moruHere.tell(false);
  }, [isHere]);

  const press = useCallback(() => screens.press('flies'), [screens]);
  const host = useMemo<AgentDockHost | null>(
    () => (standsForIt ? { name: t('name'), face: <MoruFace face="portrait" />, note: t('runs'), foldLabel: `${t('hide')} ${commandKey()}J`, onFold: press } : null),
    [standsForIt, press, t],
  );
  return { moruRef, talk, host, isHere, press, sentOff };
}
