import { VAULT_MCP_SERVER_NAME } from '../runtime-wiring/vault-mcp-server';
import { readToolConceptArgument } from '../tool-calls/tool-targets';
import { segmentsBelow, trimRoot } from './path-below';
import type { TalkPermissionRequest } from './permission-request';

/** What a notice names of a request: a file, an Atlas tool with its concept, or the agent's own title. */
export interface AskedTarget {
  detail: string;
  concept?: string;
}

const ATLAS_TOOL = `mcp__${VAULT_MCP_SERVER_NAME}__`;

export function askedTarget(request: TalkPermissionRequest, vaultRoot: string | null): AskedTarget {
  if (request.reviewKind === 'ontology-write' && request.toolName) {
    const concept = readToolConceptArgument(request.rawInput);
    return {
      detail: request.toolName.startsWith(ATLAS_TOOL) ? request.toolName.slice(ATLAS_TOOL.length) : request.toolName,
      ...(concept ? { concept } : {}),
    };
  }
  if (!request.filePath) return { detail: request.title ?? request.toolName ?? '—' };
  const below = vaultRoot ? segmentsBelow(trimRoot(vaultRoot), request.filePath) : null;
  return { detail: below && below.length > 0 ? below.join('/') : request.filePath };
}
