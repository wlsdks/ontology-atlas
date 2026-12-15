import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { AgentToolDefinition } from '@/features/vault-agent/model/agent-tools/agent-tool';

/**
 * For tests: the tools the app's bridge hands the agent, read from the same two files
 * `src-tauri/src/vault_agent_tools.rs` embeds (the construction profile plus `get_constellation`).
 */

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  previews: boolean;
}
const SURFACE = join(__dirname, '../../src-tauri/crates/mcp-server/surface');

interface SurfaceTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown> & { properties?: Record<string, unknown> };
  annotations?: { readOnlyHint?: boolean };
}

export function bridgeToolsFromSurface(): McpTool[] {
  const registry = JSON.parse(readFileSync(join(SURFACE, 'registry.json'), 'utf8')) as { constructionTools: string[] };
  const tools = JSON.parse(readFileSync(join(SURFACE, 'tools.json'), 'utf8')) as SurfaceTool[];
  const allowed = new Set([...registry.constructionTools, 'get_constellation']);
  return tools
    .filter((tool) => allowed.has(tool.name))
    .map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      readOnly: tool.annotations?.readOnlyHint === true,
      previews: Boolean(tool.inputSchema.properties?.confirm),
    }));
}

/** The bridge's tools as a provider adapter is shown them. */
export function agentToolsFrom(tools: readonly McpTool[]): AgentToolDefinition[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema as AgentToolDefinition['parameters'],
    effect: tool.readOnly ? 'read' : 'write',
  }));
}
