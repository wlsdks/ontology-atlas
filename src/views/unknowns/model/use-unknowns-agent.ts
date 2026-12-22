import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useUnverifiedConversation } from '@/widgets/acp-chat-panel';

export type UnknownsRequestKind = 'settle' | 'answer';

export interface UnknownsOpeningRequest {
  kind: UnknownsRequestKind;
  text: string;
  nonce: number;
}

/**
 * The Unknowns page's side of the conversation it shares with Needs you: which agent, whether its
 * dock is open, and the request this page sent last. A request belongs to the folder it was pressed
 * in: another folder never sends it. One the agent had not started is taken back as the page goes,
 * since the conversation outlives the page and would send it on the next visit.
 */
export function useUnknownsAgent(vaultRoot: string | null) {
  const { route, runtime, runtimes, setRuntimeId, mcpServers, ask, withdraw: takeBack } = useUnverifiedConversation(vaultRoot);
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<(UnknownsOpeningRequest & { vaultRoot: string | null }) | null>(null);
  /** Takes back the last request from the folder it was pressed in. */
  const takeBackLastRef = useRef<(() => void) | null>(null);
  useEffect(() => () => takeBackLastRef.current?.(), []);

  const start = useCallback((kind: UnknownsRequestKind, text: string) => {
    takeBackLastRef.current?.();
    const nonce = ask(text);
    takeBackLastRef.current = () => takeBack(nonce);
    setRequest({ kind, text, nonce, vaultRoot });
    setOpen(true);
  }, [ask, takeBack, vaultRoot]);

  /** Takes back a request that has not started, so it never sends. */
  const withdraw = useCallback((nonce: number) => {
    takeBack(nonce);
    setRequest((current) => (current?.nonce === nonce ? null : current));
  }, [takeBack]);

  const shown = request && request.vaultRoot === vaultRoot ? request : null;
  const openingRequest = useMemo<UnknownsOpeningRequest | null>(
    () => (shown ? { kind: shown.kind, text: shown.text, nonce: shown.nonce } : null),
    [shown],
  );
  return { route, runtime, runtimes, setRuntimeId, mcpServers, open, setOpen, openingRequest, start, withdraw };
}
