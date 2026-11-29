import { describe, expect, it } from 'vitest';

import { addressSearch, screenPathOf } from '@/shared/lib/navigation/app-address';
import { stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { AGENTS_MODELS_ADDRESS, DESTINATION_ADDRESS, MCP_CONNECTORS_ADDRESS } from '@/shared/config/destinations';

import { agentsTabOf, withAgentsTab } from './agents-tab-state';

const query = (text: string) => ({ ...Object.fromEntries(new URLSearchParams(text)), ...agentsSearch(Object.fromEntries(new URLSearchParams(text))) });

describe('agents tab state', () => {
  it('reads the three tabs and falls back to agents', () => {
    expect(agentsTabOf(query('tab=mcp'))).toBe('mcp');
    expect(agentsTabOf(query('tab=models'))).toBe('models');
    expect(agentsTabOf(query(''))).toBe('agents');
    expect(agentsTabOf(query('tab=connectors'))).toBe('agents');
  });

  it('keeps the plain address for the default tab and drops the MCP section keys with it', () => {
    expect(stringifySearch(withAgentsTab(query('tab=mcp&mcp=connectors&install=abc&guides=off'), 'agents'))).toBe('?guides=off');
    expect(stringifySearch(withAgentsTab(query(''), 'agents'))).toBe('');
  });

  it('writes the MCP tab beside the other keys', () => {
    expect(stringifySearch(withAgentsTab(query('guides=off&mcp=connectors'), 'mcp'))).toBe('?guides=off&mcp=connectors&tab=mcp');
  });

  it('writes the models tab and drops the MCP-only keys on the way', () => {
    expect(stringifySearch(withAgentsTab(query('tab=mcp&mcp=connectors&install=abc&guides=off'), 'models'))).toBe('?tab=models&guides=off');
  });

  it('the models address every door uses opens the models tab', () => {
    expect(agentsTabOf(agentsSearch(addressSearch(AGENTS_MODELS_ADDRESS)))).toBe('models');
    expect(screenPathOf(AGENTS_MODELS_ADDRESS)).toBe(screenPathOf(DESTINATION_ADDRESS.agents));
  });

  it('the MCP connectors address every door uses opens the MCP tab on its connectors group', () => {
    const search = agentsSearch(addressSearch(MCP_CONNECTORS_ADDRESS));
    expect(agentsTabOf(search)).toBe('mcp');
    expect(search.mcp).toBe('connectors');
    expect(screenPathOf(MCP_CONNECTORS_ADDRESS)).toBe(screenPathOf(DESTINATION_ADDRESS.agents));
  });
});
