import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { folderHolder, folderHolds } from '@/shared/lib/agent-chat/folder-holds';
import { useIsScreenOnShow } from '@/shared/lib/navigation/use-is-screen-on-show';

import { keptPanels } from '../model/kept-panels';
import type { AcpChatPanelProps } from './chat-panel/chat-panel-props';

/**
 * While another conversation's turn holds this folder, this one is seated with its session off:
 * it starts and resumes nothing, and its Stop is that turn's.
 */
export function useFolderBusy(keepKey: string, vaultRoot: string | null): AcpChatPanelProps['folderBusy'] {
  const holder = useSyncExternalStore(folderHolds.subscribe, () => folderHolder(keepKey, vaultRoot), () => null);
  return holder?.stop ? { stop: holder.stop, waiting: holder.waiting } : null;
}

export function KeptPanelSeat({ keepKey, props }: { keepKey: string; props: AcpChatPanelProps }) {
  const seatRef = useRef<HTMLDivElement>(null);
  const held = useFolderBusy(keepKey, props.vaultRoot);
  // A reading turn goes on beside the hold, and its panel gives way once it ends.
  const atWork = useSyncExternalStore(keptPanels.subscribe, () => keptPanels.isBusy(keepKey), () => false);
  const folderBusy = atWork ? null : held;
  const seated = folderBusy ? { ...props, sessionEnabled: false, folderBusy } : props;
  const isScreenOnShow = useIsScreenOnShow();
  const latest = useRef({ seated, isScreenOnShow });
  useLayoutEffect(() => {
    latest.current = { seated, isScreenOnShow };
  });
  useLayoutEffect(() => {
    // Asked through the ref: seating again moves the panel's node, which sets its scroll back to the top.
    seatRef.current?.appendChild(keptPanels.seat(keepKey, latest.current.seated, () => latest.current.isScreenOnShow()));
    return () => keptPanels.leave(keepKey);
  }, [keepKey]);
  useLayoutEffect(() => {
    keptPanels.update(keepKey, seated);
  });
  return <div ref={seatRef} className="contents" data-kept-agent-seat={keepKey} />;
}
