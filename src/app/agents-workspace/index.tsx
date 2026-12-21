import { AgentsPage, type AgentsSearch } from '@/views/agents';

/**
 * The Agents destination: Agent setup, on every folder and without one. MCP is part of its board,
 * not a tab: `/mcp/` and the app's deep link (`ontology-atlas://mcp?install=…`) resolve to
 * `?tab=mcp`, which opens the board.
 */
export function AgentsWorkspace({ search }: { search: AgentsSearch }) {
  // No wrapper: `AgentsPage`'s `<main>` must be the shell slot's first child, or a second
  // scroll container hides the slot's scroll from the scroll-end gate.
  return <AgentsPage search={search} />;
}
