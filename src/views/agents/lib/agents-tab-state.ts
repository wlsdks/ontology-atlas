import { AGENTS_TABS, type AgentsSearch } from '@/shared/lib/navigation/screen-searches';

/**
 * The `?tab=` query is the source of truth: a refresh, a shared link and the app's deep link
 * (`ontology-atlas://mcp?install=…`, forwarded by `/mcp/`) must all open the same tab.
 */
export type AgentsTab = (typeof AGENTS_TABS)[number];

export type { AgentsSearch } from '@/shared/lib/navigation/screen-searches';

const DEFAULT_AGENTS_TAB: AgentsTab = AGENTS_TABS[0];

export function agentsTabOf(search: AgentsSearch): AgentsTab {
  return search.tab ?? DEFAULT_AGENTS_TAB;
}

/**
 * The query with `tab` shown. The default tab omits `?tab=` so the plain URL is the one a person
 * copies. Leaving MCP drops both `?mcp=` and a consumed `?install=`, or a stale `install` reopens the
 * connectors dialog.
 */
export function withAgentsTab(search: AgentsSearch, tab: AgentsTab): AgentsSearch {
  const mcpKeys = tab === 'mcp' ? {} : { mcp: undefined, install: undefined };
  return { ...search, ...mcpKeys, tab: tab === DEFAULT_AGENTS_TAB ? undefined : tab };
}
