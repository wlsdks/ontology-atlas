import { useCallback, useMemo, useState } from 'react';

import type { AcpTurnActivity } from '@/features/acp-session';
import { keptPanels } from '../kept-panels';
import { nextRequestNonce } from '../request-nonce';
import { useRequestGivenBack } from '../left-request';
import { useVaultAgentRuntime } from '../use-vault-agent-runtime';

/** The requests the organization folder's screens send: Organization's read, Measures' find, Flow's find, and Deliverables' two. */
export type OrganizationRequestKind = 'read-sources' | 'find-measures' | 'find-flow' | 'write-deliverable' | 'fix-deliverable';

/** Long enough for an agent composing dozens of documents in one answer, which sends nothing meanwhile. */
export const ORGANIZATION_TURN_SILENCE_MS = 6 * 60_000;

export interface OrganizationOpeningRequest {
  kind: OrganizationRequestKind;
  /** What the agent receives, byte for byte. */
  text: string;
  /** The one line the conversation shows for it. */
  shown: string;
  nonce: number;
}

/**
 * The conversation of an organization folder's screen (Organization, Measures, Flow, Deliverables): which agent, whether its dock is open, and the request
 * it sends. A request belongs to the folder it was pressed in: another folder never sends it.
 */
export function useOrganizationAgent(vaultRoot: string | null) {
  const { route, runtime, runtimes, setRuntimeId, mcpServers } = useVaultAgentRuntime(vaultRoot);
  const [open, setOpen] = useState(false);
  const [activity, setActivity] = useState<AcpTurnActivity | null>(null);
  const [request, setRequest] = useState<(OrganizationOpeningRequest & { vaultRoot: string | null }) | null>(null);

  const start = useCallback((text: string, shown: string, kind: OrganizationRequestKind = 'read-sources') => {
    setRequest({ kind, text, shown, nonce: nextRequestNonce(), vaultRoot });
    setOpen(true);
  }, [vaultRoot]);

  /** Takes back a request that has not started, so it never sends. */
  const withdraw = useCallback((nonce: number) => {
    keptPanels.settleRequest(nonce);
    setRequest((current) => (current?.nonce === nonce ? { ...current, text: '' } : current));
  }, []);

  /**
   * Read as a turn ends: whether switching agent cut it off, so the agent picked sends its request
   * again. The screen then waits for that start as it did for the first.
   */
  const goesOn = useCallback((nonce: number | null) => nonce !== null && !keptPanels.isSpent(nonce), []);

  const pressed = request && request.vaultRoot === vaultRoot && request.text ? request : null;
  const openingRequest = useMemo<OrganizationOpeningRequest | null>(
    () => (pressed ? { kind: pressed.kind, text: pressed.text, shown: pressed.shown, nonce: pressed.nonce } : null),
    [pressed],
  );
  useRequestGivenBack({
    vaultRoot,
    keepKey: runtime && vaultRoot ? `organization:${vaultRoot}:${runtime.id}` : null,
    request: openingRequest,
    nameOf: (asked) => asked.shown,
  });
  return { route, runtime, runtimes, setRuntimeId, mcpServers, open, setOpen, activity, setActivity, openingRequest, start, withdraw, goesOn };
}
