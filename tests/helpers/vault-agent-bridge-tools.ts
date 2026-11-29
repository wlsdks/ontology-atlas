import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { McpTool } from '@/features/vault-agent/model/agent-tools/mcp-tool-executor';

/**
 * For tests: the tools the app's bridge hands the agent, read from the same two files
 * `src-tauri/src/vault_agent_tools.rs` embeds (the construction profile plus `get_constellation`).
 */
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
