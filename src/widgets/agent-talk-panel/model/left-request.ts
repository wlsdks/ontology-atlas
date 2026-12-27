import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import type { AgentTalkPanelProps, OpeningRequest } from '../ui/chat-panel/chat-panel-props';
import { keptPanels, type LeftRequest, type NotSentReason, type WaitingRequest } from './kept-panels';
import { useSayNotSent } from './say-not-sent';

/** How a request that went on without its screen stopped being on its own. */
export type LeftRequestEnd = 'started' | 'taken' | 'stopped' | 'unsent';

export interface StayingRequest {
  /** The conversation's props, for a dock that has not seated its panel yet. */
  props: AgentTalkPanelProps;
  /**
   * Shows the request as the app session's work, and hears its end once. Its Stop calls `stop`, which
   * takes the request back; what else ends it before it began calls `unsent`.
   */
  begin: (host: { stop: () => void; unsent: () => void }) => (end: LeftRequestEnd) => void;
  /** What `begin` shows says itself that the request was not sent. */
  saysUnsent?: boolean;
  /** Hears the end of a request that goes on behind a running turn, whose own card stands for both. */
  behind?: () => (end: LeftRequestEnd) => void;
}

type GiveBack = (waiting: WaitingRequest, reason: NotSentReason) => void;

/**
 * A screen goes while its conversation has requests to send: the one it would send first goes on by
 * itself behind a turn that goes on, or where `stay` lets it, and every other is given back. Called in
 * the layout cleanup of what holds the dock, before the conversation's panel can be dropped.
 */
export function leaveRequests({ keepKey, request, stay, giveBack }: {
  keepKey: string;
  request: OpeningRequest | null;
  stay: (waiting: WaitingRequest) => StayingRequest | null;
  giveBack: GiveBack;
}): void {
  const [first, ...rest] = keptPanels.waitingRequests(keepKey, request);
  if (!first) return;
  const lone: NotSentReason = keptPanels.atWork(keepKey) ? 'beside' : 'alone';
  rest.forEach((waiting) => waiting.settle());
  const goesOn = goOn({ keepKey, waiting: first, stay, giveBack, lone });
  if (!goesOn) {
    first.settle();
    giveBack(first, lone);
  }
  rest.forEach((waiting) => giveBack(waiting, goesOn ? 'beside' : lone));
}

function goOn({ keepKey, waiting, stay, giveBack, lone }: {
  keepKey: string;
  waiting: WaitingRequest;
  stay: (waiting: WaitingRequest) => StayingRequest | null;
  giveBack: GiveBack;
  lone: NotSentReason;
}): boolean {
  let tell: ((end: LeftRequestEnd) => void) | null = null;
  let saysUnsent = false;
  const end = (how: LeftRequestEnd) => {
    if (!tell) return;
    const told = tell;
    tell = null;
    told(how);
    if (how !== 'stopped' && how !== 'unsent') return;
    waiting.settle();
    keptPanels.release(keepKey);
    if (how === 'unsent' && !saysUnsent) giveBack(waiting, lone);
  };
  const left: LeftRequest = {
    withdraw: () => end('stopped'),
    started: () => end('started'),
    taken: () => end('taken'),
    unsent: () => end('unsent'),
  };
  const staying = stay(waiting);
  if (waiting.kind === 'door' && keptPanels.followLeft(keepKey, waiting.nonce, left)) {
    tell = staying?.behind?.() ?? (() => {});
    return true;
  }
  if (staying === null || !keptPanels.keepLeft(keepKey, staying.props, left)) return false;
  saysUnsent = staying.saysUnsent ?? false;
  tell = staying.begin({ stop: left.withdraw, unsent: left.unsent });
  return true;
}

/**
 * Runs `leave` as the screen goes, or as `vaultRoot` gives way to another folder, with the values of
 * the last render that folder had: a ref written during the commit would already hold the next one's.
 */
export function useLeaving(vaultRoot: string | null, leave: () => void): void {
  const last = useRef(leave);
  useLayoutEffect(() => () => last.current(), [vaultRoot]);
  useLayoutEffect(() => {
    last.current = leave;
  });
}

/** For a screen that says itself what became of a door's request: nothing sends it or gives it back after this. */
export const settleRequest = (nonce: number): void => {
  keptPanels.settleRequest(nonce);
};

/** Whether a door's request is not sent and nothing sends it, for a screen that shows it as under way. */
export function useIsUnsent(nonce: number | null): boolean {
  return useSyncExternalStore(keptPanels.subscribe, () => nonce !== null && keptPanels.isUnsent(nonce), () => false);
}

/** Whether a door's request is still to be sent, for a screen that keeps it past its send. */
export function useIsToBeSent(nonce: number | null): boolean {
  return useSyncExternalStore(keptPanels.subscribe, () => nonce !== null && !keptPanels.isSpent(nonce), () => false);
}

/**
 * Gives a door's request back when another takes its place, or when its screen drops it, before the
 * agent took it. `nameOf` is read as the request arrives: what it names may be the next one's later.
 * `reason` is null once a panel already shows the person that it was not sent.
 */
export function useReplacedRequest<Request extends OpeningRequest>({ vaultRoot, keepKey, request, nameOf, giveBack }: {
  vaultRoot: string | null;
  keepKey: string | null;
  request: Request | null;
  nameOf: (request: Request) => string | undefined;
  giveBack: (replaced: Request, by: Request | null, named: string | undefined, reason: NotSentReason | null) => void;
}): void {
  const last = useRef<{ vaultRoot: string | null; request: Request | null; named: string | undefined } | null>(null);
  useLayoutEffect(() => {
    const before = last.current;
    if (before && before.vaultRoot === vaultRoot && before.request?.nonce === request?.nonce) return;
    const named = request ? nameOf(request) : undefined;
    last.current = { vaultRoot, request, named };
    if (request) keptPanels.nameRequest(request.nonce, named);
    if (!before?.request?.text || before.vaultRoot !== vaultRoot) return;
    const known = keptPanels.showsUnsent(before.request.nonce);
    // The same request pressed again is still sent once.
    if (!keptPanels.settleRequest(before.request.nonce) || before.request.text === request?.text) return;
    const lone = keepKey !== null && keptPanels.atWork(keepKey) ? 'beside' : 'alone';
    giveBack(before.request, request, before.named, known ? null : request ? 'replaced' : lone);
  });
}

/** For a screen whose requests end with it: one the agent never started is given back in words. */
export function useRequestGivenBack<Request extends OpeningRequest>({ vaultRoot, keepKey, request, nameOf, onGivenBack, isHandedOver }: {
  vaultRoot: string | null;
  keepKey: string | null;
  request: Request | null;
  nameOf: (request: Request) => string | undefined;
  /** The screen's own copy of a door's request must not send it either. */
  onGivenBack?: (nonce: number) => void;
  /** Asked as the screen goes: what else looks after the request by then. */
  isHandedOver?: () => boolean;
}): void {
  const sayNotSent = useSayNotSent();
  useLeaving(vaultRoot, () => {
    if (keepKey === null || isHandedOver?.()) return;
    leaveRequests({
      keepKey,
      request,
      stay: () => null,
      giveBack: (waiting, reason) => {
        if (waiting.kind === 'door') onGivenBack?.(waiting.nonce);
        sayNotSent(waiting.named, reason);
      },
    });
  });
  useReplacedRequest({
    vaultRoot,
    keepKey,
    request,
    nameOf,
    giveBack: (replaced, _by, named, reason) => {
      onGivenBack?.(replaced.nonce);
      if (reason) sayNotSent(named, reason);
    },
  });
}
