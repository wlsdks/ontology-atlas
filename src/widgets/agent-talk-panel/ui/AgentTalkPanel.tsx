import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type ComponentProps } from 'react';

import { folderHolds } from '@/shared/lib/agent-chat/folder-holds';
import { useHeadSlot, useHeadWordsSlot } from '@/shared/ui/agent-dock/talk-head';

import { keptPanels } from '../model/kept-panels';
import { useLeaving } from '../model/left-request';
import { isMapConversation } from '../model/map-conversation';
import { useSayNotSent, useSayWorkEnded } from '../model/say-not-sent';
import type { AgentTalkPanelBodyProps } from './AgentTalkPanelBody';
import type { AgentTalkPanelProps, HeldRequest } from './chat-panel/chat-panel-props';
import { KeptPanelSeat, useUnkeptFolderBusy } from './KeptPanelSeat';
import { PanelBody, usePanelBody } from './panel-body';

/** A panel that ends with its screen. What it was told to send follows the same rules as a kept one's. */
function UnkeptPanel({ dockKey, ...props }: AgentTalkPanelProps & { dockKey: string }) {
  const typed = useRef<HeldRequest | null>(null);
  const stopped = useRef<number | null>(null);
  /** What its running turn answers; null once the person stops it. */
  const answering = useRef<string | null>(null);
  const switched = useRef(false);
  const isGone = useRef(false);
  const sayNotSent = useSayNotSent();
  const sayWorkEnded = useSayWorkEnded();
  useLeaving(null, () => {
    isGone.current = true;
    if (answering.current !== null) sayNotSent(answering.current, switched.current ? 'cutOff' : 'closed');
    if (stopped.current !== null) keptPanels.settleRequest(stopped.current);
    if (!typed.current) return;
    keptPanels.keepWords(dockKey, typed.current);
    sayNotSent(typed.current.text);
  });
  const nonce = props.openingRequest?.nonce;
  const spent = useSyncExternalStore(keptPanels.subscribe, () => nonce !== undefined && keptPanels.isSpent(nonce));
  const handed = useSyncExternalStore(keptPanels.subscribe, () => keptPanels.wordsFor(dockKey));
  const dropHanded = useCallback((inBox: readonly HeldRequest[]) => keptPanels.dropWords(dockKey, inBox), [dockKey]);
  const ownKey = `unkept:${useId()}`;
  const { vaultRoot } = props;
  const folderBusy = useUnkeptFolderBusy(vaultRoot);
  useEffect(() => () => folderHolds.tell(ownKey, []), [ownKey]);
  const [atWork, setAtWork] = useState(false);
  const { onTurnStarted, onRuntimeChange, openingRequest } = props;
  const turnStarted = useCallback<NonNullable<AgentTalkPanelProps['onTurnStarted']>>((start) => {
    answering.current = openingRequest?.text === start.text ? openingRequest.shown ?? start.text : start.text;
    return onTurnStarted?.(start) ?? null;
  }, [onTurnStarted, openingRequest]);
  const busyChanged = useCallback<NonNullable<AgentTalkPanelProps['onBusyChange']>>((busy, readOnly, _outlives, stop, waiting, stopping) => {
    setAtWork(busy);
    folderHolds.tell(ownKey, busy && !readOnly && vaultRoot ? [{ key: ownKey, folder: vaultRoot, waiting, stop, yields: true }] : []);
    if (!busy || stopping) answering.current = null;
  }, [ownKey, vaultRoot]);
  // A kept turn can start to wait while this one runs: this one ends on screen, with its Stop, first.
  const blocked = folderBusy && !atWork ? { sessionEnabled: false, folderBusy } : null;
  const load = usePanelBody(true);
  if (!load) return null;
  return (
    <PanelBody
      load={load}
      {...props}
      {...blocked}
      openingRequest={spent ? null : props.openingRequest}
      onTurnStarted={turnStarted}
      onWorkEnded={sayWorkEnded}
      onWordsUnsent={(held) => {
        if (isGone.current) return keptPanels.giveWordsBack(dockKey, held);
        if (!props.isBoxElsewhere) return false;
        keptPanels.keepWords(dockKey, held);
        return true;
      }}
      onBusyChange={busyChanged}
      onRuntimeChange={onRuntimeChange && ((picked) => {
        switched.current = picked !== props.runtimeId;
        onRuntimeChange(picked);
      })}
      onTypedRequestChange={(held) => {
        typed.current = held;
      }}
      onOpeningRequestStuck={(stuck) => {
        if (stuck === null) stopped.current = null;
      }}
      onStoppedRequest={(request, over) => {
        stopped.current = over ? null : request;
        if (over) keptPanels.settleRequest(request);
      }}
      handedRequests={handed}
      dropHandedRequests={dropHanded}
    />
  );
}

/** `kept` is false for a conversation that ends with its screen, though its dock keeps the others under `keepKey`. */
export function AgentTalkPanel({ keepKey = '', kept = true, isBehind, isScreenOnShow, ...given }: Omit<AgentTalkPanelProps, 'headSlot' | 'headWordsSlot'> & {
  keepKey?: string;
  kept?: boolean;
} & Pick<ComponentProps<typeof KeptPanelSeat>, 'isBehind' | 'isScreenOnShow'>) {
  const props: AgentTalkPanelProps = { ...given, headSlot: useHeadSlot(), headWordsSlot: useHeadWordsSlot() };
  if (!keepKey || !kept) return <UnkeptPanel dockKey={keepKey} {...props} />;
  const seated: AgentTalkPanelBodyProps = isMapConversation(keepKey) ? { ...props, mapsTheRest: true } : props;
  return <KeptPanelSeat keepKey={keepKey} props={seated} isBehind={isBehind} isScreenOnShow={isScreenOnShow} />;
}
