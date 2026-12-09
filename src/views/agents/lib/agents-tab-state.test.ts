import { describe, expect, it } from 'vitest';

import { addressSearch, screenPathOf } from '@/shared/lib/navigation/app-address';
import { stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { AGENTS_MODELS_ADDRESS, DESTINATION_ADDRESS, MCP_CONNECTORS_ADDRESS } from '@/shared/config/destinations';

import { agentsLandingOf, agentsTabOf, withAgentsTab } from './agents-tab-state';

const query = (text: string) => ({ ...Object.fromEntries(new URLSearchParams(text)), ...agentsSearch(Object.fromEntries(new URLSearchParams(text))) });

describe('agents tab state', () => {
  it('reads two tabs, and an old MCP tab link opens the agents board', () => {
    expect(agentsTabOf(query('tab=models'))).toBe('models');
    expect(agentsTabOf(query(''))).toBe('agents');
    expect(agentsTabOf(query('tab=mcp'))).toBe('agents');
    expect(agentsTabOf(query('tab=connectors'))).toBe('agents');
  });

  it('lands an old MCP tab link on the first connect press and a connectors link on that card', () => {
    expect(agentsLandingOf(query('tab=mcp'))).toBe('connect');
    expect(agentsLandingOf(query('tab=mcp&mcp=connectors'))).toBe('connectors');
    expect(agentsLandingOf(query('mcp=connectors'))).toBe('connectors');
    expect(agentsLandingOf(query(''))).toBeNull();
    expect(agentsLandingOf(query('tab=models&mcp=connectors'))).toBeNull();
  });

  it('keeps the plain address for the default tab and drops the landing keys with it', () => {
    expect(stringifySearch(withAgentsTab(query('tab=mcp&mcp=connectors&install=abc&guides=off'), 'agents'))).toBe('?guides=off');
    expect(stringifySearch(withAgentsTab(query(''), 'agents'))).toBe('');
  });

  it('writes the models tab and drops the landing keys on the way', () => {
    expect(stringifySearch(withAgentsTab(query('tab=mcp&mcp=connectors&install=abc&guides=off'), 'models'))).toBe('?tab=models&guides=off');
  });

  it('the models address every door uses opens the models tab', () => {
    expect(agentsTabOf(agentsSearch(addressSearch(AGENTS_MODELS_ADDRESS)))).toBe('models');
    expect(screenPathOf(AGENTS_MODELS_ADDRESS)).toBe(screenPathOf(DESTINATION_ADDRESS.agents));
  });

  it('the MCP connectors address every door uses opens the board on its connectors card', () => {
    const search = agentsSearch(addressSearch(MCP_CONNECTORS_ADDRESS));
    expect(agentsTabOf(search)).toBe('agents');
    expect(agentsLandingOf(search)).toBe('connectors');
    expect(screenPathOf(MCP_CONNECTORS_ADDRESS)).toBe(screenPathOf(DESTINATION_ADDRESS.agents));
  });
});
