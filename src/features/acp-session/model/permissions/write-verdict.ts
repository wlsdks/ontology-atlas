import { call } from '@/shared/lib/atlas-client/call';
import type { HostedVerdict } from '@/shared/contract/vault';

import { hasVaultMcpServer, VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import type { ActiveTurn } from '../turns/acp-turn';
import type { AcpPermissionRequest } from './permission-request';

export const ASKS: HostedVerdict = { kind: 'asks' };

/**
 * What Rust's write rule (`src-tauri/crates/agent-writes`) says of one request, apart from the
 * setting Ask before every write and the turn's restore point: both may change while it is asked,
 * so the caller reads them after. No answer, whatever the reason, is a card.
 */
export async function writeVerdict(request: AcpPermissionRequest, asked: {
  vaultRoot: string | null;
  mcpServers: unknown[] | undefined;
  /** The organization document Atlas's judge found fitting for this very request. */
  organizationFits: string | null;
  turn: Pick<ActiveTurn, 'removedConcepts' | 'removalsAllowed'>;
}): Promise<HostedVerdict> {
  if (asked.vaultRoot === null) return ASKS;
  const reply = await call('vault_agent_write', {
    vaultPath: asked.vaultRoot,
    tool: request.toolName,
    nameIs: request.writerCorrelation?.status === 'verified' ? 'verified' : 'stated',
    toolKind: request.toolKind,
    review: request.reviewKind,
    path: request.filePath,
    placed: request.pathVerdict === 'allow-inside-vault' ? 'in-vault' : 'elsewhere',
    arguments: JSON.stringify(request.rawInput),
    atlasServer: hasVaultMcpServer(asked.mcpServers) ? VAULT_MCP_SERVER_NAME : null,
    organizationFits: asked.organizationFits,
    removals: asked.turn.removalsAllowed ? { kind: 'rest-allowed' } : { kind: 'counted', soFar: asked.turn.removedConcepts.length },
  });
  return reply.kind === 'ok' ? reply.value : ASKS;
}
