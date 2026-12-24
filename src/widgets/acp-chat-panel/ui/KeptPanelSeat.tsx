import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { folderHolder, folderHolds } from '@/shared/lib/agent-chat/folder-holds';
import { useIsScreenOnShow } from '@/shared/lib/navigation/use-is-screen-on-show';

import { folderBusyFor, heldProps, keptHolder, keptPanels, subscribeToFolderBusy } from '../model/kept-panels';
import type { AcpChatPanelProps } from './chat-panel/chat-panel-props';

function useFolderHolders(key: string, vaultRoot: string | null) {
  useSyncExternalStore(keptPanels.subscribe, () => keptHolder(key, vaultRoot), () => null);
  useSyncExternalStore(folderHolds.subscribe, () => folderHolder(key, vaultRoot), () => null);
}

/** What holds this folder against a panel the keeper does not hold: its Stop is that conversation's. */
export function useUnkeptFolderBusy(vaultRoot: string | null): AcpChatPanelProps['folderBusy'] {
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

export function KeptPanelSeat({ keepKey, props }: { keepKey: string; props: AcpChatPanelProps }) {
  const seatRef = useRef<HTMLDivElement>(null);
  // Draws the seat again as the folder is held or let go, so `update` lets go of what ended there meanwhile.
  useFolderHolders(keepKey, props.vaultRoot);
  useSyncExternalStore(keptPanels.subscribe, () => keptPanels.isBusy(keepKey), () => false);
  const isScreenOnShow = useIsScreenOnShow();
  const latest = useRef({ props, isScreenOnShow });
  useLayoutEffect(() => {
    latest.current = { props, isScreenOnShow };
  });
  useLayoutEffect(() => {
    // Asked through the ref: seating again moves the panel's node, which sets its scroll back to the top.
    seatRef.current?.appendChild(keptPanels.seat(keepKey, latest.current.props, () => latest.current.isScreenOnShow()));
    return () => keptPanels.leave(keepKey);
  }, [keepKey]);
  useLayoutEffect(() => {
    keptPanels.update(keepKey, props);
  });
  return <div ref={seatRef} className="contents" data-kept-agent-seat={keepKey} />;
}
