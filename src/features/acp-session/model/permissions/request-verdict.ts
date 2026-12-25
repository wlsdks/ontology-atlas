import type { AgentsOperations, HostedVerdict } from '@/shared/contract/agents';
import { call } from '@/shared/lib/atlas-client/call';

import type { ActiveTurn } from '../turns/acp-turn';
import type { AcpPermissionRequest } from './permission-request';

declare module '@/shared/lib/atlas-client/call' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- the map joins the others whole
  interface Operations extends AgentsOperations {}
}

export const ASKS: HostedVerdict = { kind: 'asks' };

/** The conversation a request is judged in. */
export interface JudgedIn {
  /** Atlas's id of the running agent program, which holds the folder its files are placed by. */
  acpSessionId: string | null;
  vaultRoot: string | null;
  /** The name the session gave the Atlas server; null when it has none. */
  atlasServer: string | null;
}

/**
 * What Rust's rule (`src-tauri/crates/agent-writes`) says of one request, apart from the setting Ask
 * before every write and the turn's restore point: both may change while it is asked, so the caller
 * reads them after. No answer, whatever the reason, is a card.
 */
export async function requestVerdict(request: AcpPermissionRequest, { acpSessionId, vaultRoot, atlasServer }: JudgedIn, asked: {
  /** The organization document Atlas's judge found fitting for this very request. */
  organizationFits: string | null;
  turn: Pick<ActiveTurn, 'removedConcepts' | 'removalsAllowed'> | null;
} = { organizationFits: null, turn: null }): Promise<HostedVerdict> {
  if (acpSessionId === null || vaultRoot === null) return ASKS;
  const reply = await call('agent_request_verdict', {
    sessionId: acpSessionId,
    vaultPath: vaultRoot,
    tool: request.toolName,
    nameIs: request.writerCorrelation?.status === 'verified' ? 'verified' : 'stated',
    toolKind: request.toolKind,
    review: request.reviewKind,
    listed: [...(request.statedPaths ?? [])],
    arguments: JSON.stringify(request.rawInput),
    atlasServer,
    organizationFits: asked.organizationFits,
    removals: asked.turn?.removalsAllowed ? { kind: 'rest-allowed' } : { kind: 'counted', soFar: asked.turn?.removedConcepts.length ?? 0 },
  });
  return reply.kind === 'ok' ? reply.value : ASKS;
}
