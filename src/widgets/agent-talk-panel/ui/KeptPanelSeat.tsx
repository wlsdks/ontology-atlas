import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { folderHolder, folderHolds } from '@/shared/lib/agent-chat/folder-holds';
import { useIsScreenOnShow } from '@/shared/lib/navigation/use-is-screen-on-show';

import { folderBusyFor, heldProps, keptHolder, keptPanels, subscribeToFolderBusy } from '../model/kept-panels';
import type { AgentTalkPanelProps } from './chat-panel/chat-panel-props';

function useFolderHolders(key: string, vaultRoot: string | null) {
  useSyncExternalStore(keptPanels.subscribe, () => keptHolder(key, vaultRoot), () => null);
  useSyncExternalStore(folderHolds.subscribe, () => folderHolder(key, vaultRoot), () => null);
}

/** What holds this folder against a panel the keeper does not hold: its Stop is that conversation's. */
export function useUnkeptFolderBusy(vaultRoot: string | null): AgentTalkPanelProps['folderBusy'] {
  useFolderHolders('', vaultRoot);
  return folderBusyFor('', vaultRoot);
}

/** Whether a conversation whose key begins with `prefix` waits for another one of its folder, with a card that says why. */
export function useIsHeldBack(prefix: string | null): boolean {
  return useSyncExternalStore(
    subscribeToFolderBusy,
    () => prefix !== null && keptPanels.read().some((panel) => panel.key.startsWith(prefix) && Boolean(heldProps(panel.key, panel.props).folderBusy?.work)),
    () => false,
  );
}

export function KeptPanelSeat({ keepKey, props, isBehind = false, isScreenOnShow: givenOnShow }: {
  keepKey: string;
  props: AgentTalkPanelProps;
  /** Its seat stays drawn behind another screen, from which no one sees or reaches the panel. */
  isBehind?: boolean;
  /** From the screen, for a seat drawn outside it. */
  isScreenOnShow?: () => boolean;
}) {
  const seatRef = useRef<HTMLDivElement>(null);
  // Draws the seat again as the folder is held or let go, so `update` lets go of what ended there meanwhile.
  useFolderHolders(keepKey, props.vaultRoot);
  useSyncExternalStore(keptPanels.subscribe, () => keptPanels.isBusy(keepKey), () => false);
  const ownOnShow = useIsScreenOnShow();
  const isScreenOnShow = givenOnShow ?? ownOnShow;
  const latest = useRef({ props, isScreenOnShow });
  useLayoutEffect(() => {
    latest.current = { props, isScreenOnShow };
  });
  useLayoutEffect(() => {
    if (isBehind) {
      keptPanels.standBehind(keepKey);
      return;
    }
    // Asked through the ref, and left where it already is: moving the panel's node sets its scroll back to the top.
    const node = keptPanels.seat(keepKey, latest.current.props, () => latest.current.isScreenOnShow());
    if (node.parentElement !== seatRef.current) seatRef.current?.appendChild(node);
  }, [isBehind, keepKey]);
  useLayoutEffect(() => () => keptPanels.leave(keepKey), [keepKey]);
  useLayoutEffect(() => {
    // Behind, it takes nothing new, or it would end the conversation of the screen in front.
    if (!isBehind) keptPanels.update(keepKey, props);
  });
  return <div ref={seatRef} className="contents" data-kept-agent-seat={keepKey} />;
}
