import type { AgentsSearch } from '@/shared/lib/navigation/screen-searches';

/**
 * The `?tab=` query is the source of truth: a refresh, a shared link and the app's deep link
 * (`ontology-atlas://mcp?install=…`, forwarded by `/mcp/`) must all open the same view. Without
 * `?tab=` the page opens on its landing tab (`landingTabOf`); MCP connections, models
 * and Atlas Hand (`apps`), which uses this Mac's apps, each have their own.
 */
export const AGENTS_VIEW_TABS = ['agents', 'mcp', 'models', 'apps'] as const;

export type AgentsTab = (typeof AGENTS_VIEW_TABS)[number];

export type { AgentsSearch } from '@/shared/lib/navigation/screen-searches';

/** The tab an address names: `?mcp=connectors` and an `install` link land on the outside servers, which the MCP tab holds. */
export function namedTabOf(search: AgentsSearch): AgentsTab | undefined {
  if (search.tab === 'models' || search.tab === 'apps') return search.tab;
  if (search.tab === 'mcp' || search.mcp === 'connectors' || search.install) return 'mcp';
  if (search.tab === 'agents') return 'agents';
  return undefined;
}

/** The folder's agent config files as read back from disk (`agentConfigStatus`). */
export interface FolderAgentConfig {
  mcpJson: boolean;
  mcpJsonValid?: boolean;
  codexConfig: boolean;
  codexConfigValid?: boolean;
}

/**
 * Where a plain `/agents/` arrival lands. A folder whose agents read nothing yet opens on MCP, since
 * one Connect there is what lets a coding agent read the map before it works; otherwise, and before
 * the folder's config files are read, on the chat agents. Only the two files Atlas writes and reads
 * back count as a connection (`.mcp.json`, `.codex/config.toml`). A folder connected by a command
 * (`isConnectedByCommand`) says nothing Atlas can read back, so it opens on the chat agents.
 */
export function landingTabOf(folder: { open: boolean; byCommand?: boolean; agentConfig: FolderAgentConfig | null }): AgentsTab {
  if (!folder.open || folder.byCommand || !folder.agentConfig) return 'agents';
  const { mcpJson, mcpJsonValid, codexConfig, codexConfigValid } = folder.agentConfig;
  const connected = (mcpJson && mcpJsonValid !== false) || (codexConfig && codexConfigValid !== false);
  return connected ? 'agents' : 'mcp';
}

/** Whether an arrival scrolls to the outside MCP servers: only `?mcp=connectors` asks for it. */
export function landsOnConnectors(search: AgentsSearch): boolean {
  return namedTabOf(search) === 'mcp' && search.mcp === 'connectors';
}

/**
 * The query with `tab` shown. The landing tab omits `?tab=` so the plain URL is the one a person
 * copies; any other tab is written, or the plain URL would land back on the landing tab. Choosing a
 * tab drops the landing keys and a consumed `?install=`, or a stale `install` reopens the connectors
 * dialog.
 */
export function withAgentsTab(search: AgentsSearch, tab: AgentsTab, landing: AgentsTab = 'agents'): AgentsSearch {
  return { ...search, mcp: undefined, install: undefined, tab: tab === landing ? undefined : tab };
}
