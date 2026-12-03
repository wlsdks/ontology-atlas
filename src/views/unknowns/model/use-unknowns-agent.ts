import { useCallback, useState } from 'react';

import { useVaultAgentRuntime } from '@/widgets/acp-chat-panel';

export type UnknownsRequestKind = 'settle' | 'answer';

export interface UnknownsOpeningRequest {
  kind: UnknownsRequestKind;
  text: string;
  nonce: number;
}

/** The Unknowns page's own conversation: which agent, whether its dock is open, and the request it sends. */
export function useUnknownsAgent(vaultRoot: string | null) {
  const { route, runtime, runtimes, setRuntimeId, mcpServers } = useVaultAgentRuntime(vaultRoot);
  const [open, setOpen] = useState(false);
  const [openingRequest, setOpeningRequest] = useState<UnknownsOpeningRequest | null>(null);

  const start = useCallback((kind: UnknownsRequestKind, text: string) => {
    setOpeningRequest((current) => ({ kind, text, nonce: (current?.nonce ?? 0) + 1 }));
    setOpen(true);
  }, []);

  return { route, runtime, runtimes, setRuntimeId, mcpServers, open, setOpen, openingRequest, start };
}
