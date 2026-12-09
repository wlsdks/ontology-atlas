import type { AgentsSearch } from '@/shared/lib/navigation/screen-searches';

/**
 * The `?tab=` query is the source of truth: a refresh, a shared link and the app's deep link
 * (`ontology-atlas://mcp?install=…`, forwarded by `/mcp/`) must all open the same view. The MCP
 * tab merged into the agents board, so an old `?tab=mcp` link opens the board.
 */
export const AGENTS_VIEW_TABS = ['agents', 'models'] as const;

export type AgentsTab = (typeof AGENTS_VIEW_TABS)[number];

export type { AgentsSearch } from '@/shared/lib/navigation/screen-searches';

export function agentsTabOf(search: AgentsSearch): AgentsTab {
  return search.tab === 'models' ? 'models' : 'agents';
}

/**
 * Where an arrival on the board lands: `?mcp=connectors` on the outside MCP servers card, an old
 * `?tab=mcp` link on the first connect press, otherwise nowhere in particular.
 */
export function agentsLandingOf(search: AgentsSearch): 'connectors' | 'connect' | null {
  if (agentsTabOf(search) !== 'agents') return null;
  if (search.mcp === 'connectors') return 'connectors';
  return search.tab === 'mcp' ? 'connect' : null;
}

/**
 * The query with `tab` shown. The default tab omits `?tab=` so the plain URL is the one a person
 * copies. Choosing a tab drops the landing keys and a consumed `?install=`, or a stale `install`
 * reopens the connectors dialog.
 */
export function withAgentsTab(search: AgentsSearch, tab: AgentsTab): AgentsSearch {
  return { ...search, mcp: undefined, install: undefined, tab: tab === 'agents' ? undefined : tab };
}
