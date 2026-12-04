import { useCallback, useMemo, useState } from 'react';

import { useVaultAgentRuntime } from '@/widgets/acp-chat-panel';

/** The requests the organization folder's screens send: Organization's read, and Deliverables' two. */
export type OrganizationRequestKind = 'read-sources' | 'write-deliverable' | 'fix-deliverable';

export interface OrganizationOpeningRequest {
  kind: OrganizationRequestKind;
  /** What the agent receives, byte for byte. */
  text: string;
  /** The one line the conversation shows for it. */
  shown: string;
  nonce: number;
}

/**
 * The conversation of an organization folder's screen (Organization, Deliverables): which agent, whether its dock is open, and the request
 * it sends. A request belongs to the folder it was pressed in: another folder never sends it.
 */
export function useOrganizationAgent(vaultRoot: string | null) {
  const { route, runtime, runtimes, setRuntimeId, mcpServers } = useVaultAgentRuntime(vaultRoot);
  const [open, setOpen] = useState(false);
  const [request, setRequest] = useState<(OrganizationOpeningRequest & { vaultRoot: string | null }) | null>(null);

  const start = useCallback((text: string, shown: string, kind: OrganizationRequestKind = 'read-sources') => {
    setRequest((current) => ({ kind, text, shown, nonce: (current?.nonce ?? 0) + 1, vaultRoot }));
    setOpen(true);
  }, [vaultRoot]);

  /** Takes back a request that has not started, so it never sends. */
  const withdraw = useCallback((nonce: number) => {
    setRequest((current) => (current?.nonce === nonce ? { ...current, text: '' } : current));
  }, []);

  const pressed = request && request.vaultRoot === vaultRoot && request.text ? request : null;
  const openingRequest = useMemo<OrganizationOpeningRequest | null>(
    () => (pressed ? { kind: pressed.kind, text: pressed.text, shown: pressed.shown, nonce: pressed.nonce } : null),
    [pressed],
  );
  return { route, runtime, runtimes, setRuntimeId, mcpServers, open, setOpen, openingRequest, start, withdraw };
}
