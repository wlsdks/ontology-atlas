import { useLayoutEffect, useRef } from 'react';
import { useTranslations } from 'use-intl';

import { useToast } from '@/shared/ui';

import type { AcpChatPanelProps, OpeningRequest } from '../ui/chat-panel/chat-panel-props';
import { keptPanels, type WaitingRequest } from './kept-panels';

/** How a request that went on without its screen stopped being on its own. */
export type LeftRequestEnd = 'started' | 'taken' | 'stopped' | 'unsent';

export interface StayingRequest {
  /** The conversation's props, for a dock that has not seated its panel yet. */
  props: AcpChatPanelProps;
  /** Shows the request as the app session's work; `stop` takes it back, and the answer hears its end once. */
  begin: (stop: () => void) => (end: LeftRequestEnd) => void;
}

/**
 * A screen goes while the agent of its conversation is still starting: the request waiting there goes
 * on by itself where `stay` lets it, and is given back otherwise. Called in the layout cleanup of
 * what holds the dock, which runs before the dock's own seat leaves.
 */
export function leaveRequest({ keepKey, request, stay, giveBack }: {
  keepKey: string;
  request: OpeningRequest | null;
  stay: (waiting: WaitingRequest) => StayingRequest | null;
  giveBack: (waiting: WaitingRequest) => void;
}): void {
  const waiting = keptPanels.waitingRequest(keepKey, request);
  if (!waiting) return;
  const staying = stay(waiting);
  let tell: ((end: LeftRequestEnd) => void) | null = null;
  const end = (how: LeftRequestEnd) => {
    const told = tell;
    tell = null;
    told?.(how);
    if (told && (how === 'stopped' || how === 'unsent')) keptPanels.release(keepKey);
  };
  const kept = staying !== null && keptPanels.keepLeft(keepKey, staying.props, {
    withdraw: () => end('stopped'),
    started: () => end('started'),
    taken: () => end('taken'),
    unsent: () => end('unsent'),
  });
  if (kept) tell = staying.begin(() => end('stopped'));
  else giveBack(waiting);
}

/** Says on the next screen that a request never reached the agent; `named` tells which one. */
export function useSayNotSent(): (named: string | undefined) => void {
  const t = useTranslations('acpChat');
  const toast = useToast();
  return (named) => {
    const description = named?.trim().split('\n')[0];
    toast.show(t('connectStopped.body'), 'error', undefined, description ? { description } : undefined);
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

/** For a screen whose requests end with it: one the agent never started is given back as the screen goes. */
export function useRequestGivenBack(vaultRoot: string | null, keepKey: string | null, request: OpeningRequest | null): void {
  const sayNotSent = useSayNotSent();
  useLeaving(vaultRoot, () => {
    if (keepKey === null) return;
    leaveRequest({
      keepKey,
      request,
      stay: () => null,
      giveBack: ({ nonce, text }) => sayNotSent(nonce === null ? text : request?.shown),
    });
  });
}
