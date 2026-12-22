import { describe, expect, it } from 'vitest';

import { addressSearch, screenPathOf } from '@/shared/lib/navigation/app-address';
import { stringifySearch } from '@/shared/lib/navigation/atlas-search';
import { agentsSearch } from '@/shared/lib/navigation/screen-searches';
import { AGENTS_MODELS_ADDRESS, DESTINATION_ADDRESS, MCP_CONNECTORS_ADDRESS } from '@/shared/config/destinations';

import { agentsTabOf, landingTabOf, landsOnConnectors, withAgentsTab } from './agents-tab-state';

const query = (text: string) => ({ ...Object.fromEntries(new URLSearchParams(text)), ...agentsSearch(Object.fromEntries(new URLSearchParams(text))) });

describe('agents tab state', () => {
  it('reads three tabs, and a connectors or install link opens the MCP tab', () => {
    expect(agentsTabOf(query('tab=models'))).toBe('models');
    expect(agentsTabOf(query(''))).toBe('agents');
    expect(agentsTabOf(query('tab=mcp'))).toBe('mcp');
    expect(agentsTabOf(query('mcp=connectors'))).toBe('mcp');
    expect(agentsTabOf(query('install=abc'))).toBe('mcp');
    expect(agentsTabOf(query('tab=connectors'))).toBe('agents');
  });

  it('opens a plain address on the landing tab, and an explicit tab wins over it', () => {
    expect(agentsTabOf(query(''), 'mcp')).toBe('mcp');
    expect(agentsTabOf(query('tab=agents'), 'mcp')).toBe('agents');
    expect(agentsTabOf(query('tab=models'), 'mcp')).toBe('models');
    expect(agentsTabOf(query('tab=agents'))).toBe('agents');
  });

  it('lands on MCP only for an open folder whose agents read nothing yet', () => {
    const none = { mcpJson: false, codexConfig: false };
    expect(landingTabOf({ open: true, agentConfig: none })).toBe('mcp');
    // A config file that holds another server, not this folder's, connects nothing.
    expect(landingTabOf({ open: true, agentConfig: { ...none, mcpJson: true, mcpJsonValid: false } })).toBe('mcp');
    expect(landingTabOf({ open: true, agentConfig: { ...none, mcpJson: true, mcpJsonValid: true } })).toBe('agents');
    expect(landingTabOf({ open: true, agentConfig: { ...none, codexConfig: true, codexConfigValid: true } })).toBe('agents');
    expect(landingTabOf({ open: false, agentConfig: none })).toBe('agents');
    expect(landingTabOf({ open: true, byCommand: true, agentConfig: none })).toBe('agents');
    expect(landingTabOf({ open: true, agentConfig: null })).toBe('agents');
  });

  it('writes the chat tab when the landing tab is MCP, or the plain address would land back on MCP', () => {
    expect(stringifySearch(withAgentsTab(query(''), 'agents', 'mcp'))).toBe('?tab=agents');
    expect(stringifySearch(withAgentsTab(query('tab=agents'), 'mcp', 'mcp'))).toBe('');
  });

  it('scrolls to the outside servers only for a connectors link', () => {
    expect(landsOnConnectors(query('tab=mcp&mcp=connectors'))).toBe(true);
    expect(landsOnConnectors(query('mcp=connectors'))).toBe(true);
    expect(landsOnConnectors(query('tab=mcp'))).toBe(false);
    expect(landsOnConnectors(query(''))).toBe(false);
    expect(landsOnConnectors(query('tab=models&mcp=connectors'))).toBe(false);
  });

  it('keeps the plain address for the default tab and drops the landing keys with it', () => {
    expect(stringifySearch(withAgentsTab(query('tab=mcp&mcp=connectors&install=abc&guides=off'), 'agents'))).toBe('?guides=off');
    expect(stringifySearch(withAgentsTab(query(''), 'agents'))).toBe('');
  });

  it('writes the models and MCP tabs and drops the landing keys on the way', () => {
    expect(stringifySearch(withAgentsTab(query('tab=mcp&mcp=connectors&install=abc&guides=off'), 'models'))).toBe('?tab=models&guides=off');
    expect(stringifySearch(withAgentsTab(query('mcp=connectors&guides=off'), 'mcp'))).toBe('?guides=off&tab=mcp');
  });

  it('the models address every door uses opens the models tab', () => {
    expect(agentsTabOf(agentsSearch(addressSearch(AGENTS_MODELS_ADDRESS)))).toBe('models');
    expect(screenPathOf(AGENTS_MODELS_ADDRESS)).toBe(screenPathOf(DESTINATION_ADDRESS.agents));
  });

  it('the MCP connectors address every door uses opens the MCP tab on its connectors section', () => {
    const search = agentsSearch(addressSearch(MCP_CONNECTORS_ADDRESS));
    expect(agentsTabOf(search)).toBe('mcp');
    expect(landsOnConnectors(search)).toBe(true);
    expect(screenPathOf(MCP_CONNECTORS_ADDRESS)).toBe(screenPathOf(DESTINATION_ADDRESS.agents));
  });
});
