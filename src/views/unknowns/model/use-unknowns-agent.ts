import { useCallback, useMemo, useState } from 'react';
import { useTranslations } from 'use-intl';

import { useRequestGivenBack, useUnverifiedConversation } from '@/widgets/agent-talk-panel';

export type UnknownsRequestKind = 'settle' | 'answer';

export interface UnknownsOpeningRequest {
  kind: UnknownsRequestKind;
  text: string;
  nonce: number;
}

/**
 * The Unknowns page's side of the conversation it shares with Needs you: which agent, whether its
 * dock is open, and the request this page sent last. A request belongs to the folder it was pressed
 * in: another folder never sends it. One the agent had not started is given back in words as the page
 * goes, and taken back, since the conversation outlives the page and would send it on the next visit.
 */
export function useUnknownsAgent(vaultRoot: string | null) {
  const t = useTranslations('unknowns');
  const { route, runtime, runtimes, setRuntimeId, mcpServers, dockProps, ask, withdraw: takeBack } = useUnverifiedConversation(vaultRoot);
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<(UnknownsOpeningRequest & { vaultRoot: string | null }) | null>(null);

  const start = useCallback((kind: UnknownsRequestKind, text: string, shown: string) => {
    setRequest({ kind, text, nonce: ask(text, shown), vaultRoot });
    setOpen(true);
  }, [ask, vaultRoot]);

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
  useRequestGivenBack({
    vaultRoot,
    keepKey: runtime ? dockProps.keepKey : null,
    request: openingRequest,
    nameOf: ({ kind }) => t(kind === 'settle' ? 'settle' : 'answerAction'),
    onGivenBack: takeBack,
  });
  return { route, runtime, runtimes, setRuntimeId, mcpServers, open, setOpen, openingRequest, start, withdraw };
}
