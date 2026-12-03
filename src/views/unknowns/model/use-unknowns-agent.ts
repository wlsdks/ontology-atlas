import { useCallback, useMemo, useState } from 'react';

import { useVaultAgentRuntime } from '@/widgets/acp-chat-panel';

export type UnknownsRequestKind = 'settle' | 'answer';

export interface UnknownsOpeningRequest {
  kind: UnknownsRequestKind;
  text: string;
  nonce: number;
}

/**
 * The Unknowns page's own conversation: which agent, whether its dock is open, and the request it
 * sends. A request belongs to the folder it was pressed in: another folder never sends it.
 */
export function useUnknownsAgent(vaultRoot: string | null) {
  const { route, runtime, runtimes, setRuntimeId, mcpServers } = useVaultAgentRuntime(vaultRoot);
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<(UnknownsOpeningRequest & { vaultRoot: string | null }) | null>(null);

  const start = useCallback((kind: UnknownsRequestKind, text: string) => {
    setRequest((current) => ({ kind, text, nonce: (current?.nonce ?? 0) + 1, vaultRoot }));
    setOpen(true);
  }, [vaultRoot]);

  /** Takes back a request that has not started, so it never sends. */
  const withdraw = useCallback((nonce: number) => {
    setRequest((current) => (current?.nonce === nonce ? { ...current, text: '' } : current));
  }, []);

  const shown = request && request.vaultRoot === vaultRoot && request.text ? request : null;
  const openingRequest = useMemo<UnknownsOpeningRequest | null>(
    () => (shown ? { kind: shown.kind, text: shown.text, nonce: shown.nonce } : null),
    [shown],
  );
  return { route, runtime, runtimes, setRuntimeId, mcpServers, open, setOpen, openingRequest, start, withdraw };
}
