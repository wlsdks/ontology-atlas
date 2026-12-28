import type { AgentsSearch } from '@/shared/lib/navigation/screen-searches';

/**
 * The `?tab=` query is the source of truth: a refresh, a shared link and the app's deep link
 * (`ontology-atlas://mcp?install=…`, forwarded by `/mcp/`) must all open the same view. Without
 * `?tab=` the page opens on its landing tab (`useAgentsLanding`); MCP connections
 * and models each have their own.
 */
export const AGENTS_VIEW_TABS = ['agents', 'mcp', 'models'] as const;

export type AgentsTab = (typeof AGENTS_VIEW_TABS)[number];

export type { AgentsSearch } from '@/shared/lib/navigation/screen-searches';

/** The tab an address names: `?mcp=connectors` and an `install` link land on the outside servers, which the MCP tab holds. */
export function namedTabOf(search: AgentsSearch): AgentsTab | undefined {
  if (search.tab === 'models') return search.tab;
  if (search.tab === 'mcp' || search.mcp === 'connectors' || search.install) return 'mcp';
  if (search.tab === 'agents') return 'agents';
  return undefined;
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
