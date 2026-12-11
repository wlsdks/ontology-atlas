import type { AgentsSearch } from '@/shared/lib/navigation/screen-searches';

/**
 * The `?tab=` query is the source of truth: a refresh, a shared link and the app's deep link
 * (`ontology-atlas://mcp?install=…`, forwarded by `/mcp/`) must all open the same view. The chat
 * agents are the default tab; MCP connections and models each have their own.
 */
export const AGENTS_VIEW_TABS = ['agents', 'mcp', 'models'] as const;

export type AgentsTab = (typeof AGENTS_VIEW_TABS)[number];

export type { AgentsSearch } from '@/shared/lib/navigation/screen-searches';

/** `?mcp=connectors` and an `install` link land on the outside servers, which the MCP tab holds. */
export function agentsTabOf(search: AgentsSearch): AgentsTab {
  if (search.tab === 'models') return 'models';
  if (search.tab === 'mcp' || search.mcp === 'connectors' || search.install) return 'mcp';
  return 'agents';
}

/** Whether an arrival scrolls to the outside MCP servers: only `?mcp=connectors` asks for it. */
export function landsOnConnectors(search: AgentsSearch): boolean {
  return agentsTabOf(search) === 'mcp' && search.mcp === 'connectors';
}

/**
 * The query with `tab` shown. The default tab omits `?tab=` so the plain URL is the one a person
 * copies. Choosing a tab drops the landing keys and a consumed `?install=`, or a stale `install`
 * reopens the connectors dialog.
 */
export function withAgentsTab(search: AgentsSearch, tab: AgentsTab): AgentsSearch {
  return { ...search, mcp: undefined, install: undefined, tab: tab === 'agents' ? undefined : tab };
}
