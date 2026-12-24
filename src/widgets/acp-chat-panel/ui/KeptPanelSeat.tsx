import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { useIsScreenOnShow } from '@/shared/lib/navigation/use-is-screen-on-show';

import { folderBusyOf, folderHolder, heldProps, keptPanels } from '../model/kept-panels';
import type { AcpChatPanelProps } from './chat-panel/chat-panel-props';

/** What holds this folder against a panel the keeper does not hold: its Stop is that conversation's. */
export function useUnkeptFolderBusy(vaultRoot: string | null): AcpChatPanelProps['folderBusy'] {
  return folderBusyOf(useSyncExternalStore(keptPanels.subscribe, () => folderHolder('', vaultRoot), () => null));
}

/** Whether a conversation whose key begins with `prefix` waits for another one of its folder, with a card that says why. */
export function useIsHeldBack(prefix: string | null): boolean {
  return useSyncExternalStore(
    keptPanels.subscribe,
    () => prefix !== null && keptPanels.read().some((panel) => panel.key.startsWith(prefix) && Boolean(heldProps(panel.key, panel.props).folderBusy?.work)),
    () => false,
  );
}

export function KeptPanelSeat({ keepKey, props }: { keepKey: string; props: AcpChatPanelProps }) {
  const seatRef = useRef<HTMLDivElement>(null);
  // Draws the seat again as the folder is held or let go, so `update` lets go of what ended there meanwhile.
  useSyncExternalStore(keptPanels.subscribe, () => folderHolder(keepKey, props.vaultRoot), () => null);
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
