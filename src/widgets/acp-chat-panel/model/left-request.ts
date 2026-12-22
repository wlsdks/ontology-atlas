import { useLayoutEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { useToast } from '@/shared/ui';

import type { AcpChatPanelProps, OpeningRequest } from '../ui/chat-panel/chat-panel-props';
import { keptPanels, type LeftRequest, type WaitingRequest } from './kept-panels';

/** How a request that went on without its screen stopped being on its own. */
export type LeftRequestEnd = 'started' | 'taken' | 'stopped' | 'unsent';

export interface StayingRequest {
  /** The conversation's props, for a dock that has not seated its panel yet. */
  props: AcpChatPanelProps;
  /**
   * Shows the request as the app session's work, and hears its end once. Its Stop calls `stop`, which
   * takes the request back; what else ends it before it began calls `unsent`.
   */
  begin: (host: { stop: () => void; unsent: () => void }) => (end: LeftRequestEnd) => void;
  /** What `begin` shows says itself that the request was not sent. */
  saysUnsent?: boolean;
}

/** Whether anything else of the conversation goes on, which the words given back must not deny. */
export type NotSentReason = 'alone' | 'beside' | 'replaced';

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
  rest.forEach((waiting) => waiting.settle());
  const goesOn = goOn(keepKey, first, stay, giveBack);
  if (!goesOn) {
    first.settle();
    giveBack(first, 'alone');
  }
  rest.forEach((waiting) => giveBack(waiting, goesOn ? 'beside' : 'alone'));
}

function goOn(keepKey: string, waiting: WaitingRequest, stay: (waiting: WaitingRequest) => StayingRequest | null, giveBack: GiveBack): boolean {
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
    if (how === 'unsent' && !saysUnsent) giveBack(waiting, 'alone');
  };
  const left: LeftRequest = {
    withdraw: () => end('stopped'),
    started: () => end('started'),
    taken: () => end('taken'),
    unsent: () => end('unsent'),
  };
  if (waiting.kind === 'door' && keptPanels.followLeft(keepKey, waiting.nonce, left)) {
    tell = () => {};
    return true;
  }
  const staying = waiting.kind === 'words' ? null : stay(waiting);
  if (staying === null || !keptPanels.keepLeft(keepKey, staying.props, left)) return false;
  saysUnsent = staying.saysUnsent ?? false;
  tell = staying.begin({ stop: left.withdraw, unsent: left.unsent });
  return true;
}

/** Says on whatever screen is open that a request never reached the agent; `named` tells which one. */
export function useSayNotSent(): (named: string | undefined, reason?: NotSentReason) => void {
  const t = useTranslations('acpChat');
  const toast = useToast();
  return (named, reason = 'alone') => {
    const description = named?.trim().split('\n')[0];
    toast.show(
      reason === 'alone' ? t('connectStopped.body') : t(`requestNotSent.${reason}`),
      'error',
      undefined,
      description ? { description } : undefined,
    );
  };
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

/**
 * Gives a door's request back when another takes its place, or when its screen drops it, before the
 * agent took it. `nameOf` is read as the request arrives: what it names may be the next one's later.
 */
export function useReplacedRequest<Request extends OpeningRequest>({ vaultRoot, request, nameOf, giveBack }: {
  vaultRoot: string | null;
  request: Request | null;
  nameOf: (request: Request) => string | undefined;
  giveBack: (replaced: Request, by: Request | null, named: string | undefined) => void;
}): void {
  const last = useRef<{ vaultRoot: string | null; request: Request | null; named: string | undefined } | null>(null);
  useLayoutEffect(() => {
    const before = last.current;
    if (before && before.vaultRoot === vaultRoot && before.request?.nonce === request?.nonce) return;
    last.current = { vaultRoot, request, named: request ? nameOf(request) : undefined };
    if (!before?.request?.text || before.vaultRoot !== vaultRoot || !keptPanels.settleRequest(before.request.nonce)) return;
    // The same request pressed again is still sent once.
    if (before.request.text !== request?.text) giveBack(before.request, request, before.named);
  });
}

/** For a screen whose requests end with it: one the agent never started is given back in words. */
export function useRequestGivenBack<Request extends OpeningRequest>({ vaultRoot, keepKey, request, nameOf, onGivenBack }: {
  vaultRoot: string | null;
  keepKey: string | null;
  request: Request | null;
  nameOf: (request: Request) => string | undefined;
  /** The screen's own copy of a door's request must not send it either. */
  onGivenBack?: (nonce: number) => void;
}): void {
  const sayNotSent = useSayNotSent();
  useLeaving(vaultRoot, () => {
    if (keepKey === null) return;
    leaveRequests({
      keepKey,
      request,
      stay: () => null,
      giveBack: (waiting, reason) => {
        if (waiting.kind === 'door') onGivenBack?.(waiting.nonce);
        sayNotSent(waiting.kind === 'door' && request ? nameOf(request) : waiting.text, reason);
      },
    });
  });
  useReplacedRequest({
    vaultRoot,
    request,
    nameOf,
    giveBack: (replaced, by, named) => {
      onGivenBack?.(replaced.nonce);
      sayNotSent(named, by ? 'replaced' : 'alone');
    },
  });
}
