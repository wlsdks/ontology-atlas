import { describe, expect, it } from 'vitest';

import { addressSearch, screenPathOf } from '@/shared/lib/navigation/app-address';
import { firstSearchText } from '@/shared/lib/navigation/search-text';
import { AGENTS_MODELS_ADDRESS, DESTINATION_ADDRESS, MCP_CONNECTORS_ADDRESS } from '@/shared/config/destinations';

import { AGENTS_TAB_PARAM, buildAgentsTabHref, parseAgentsTab } from './agents-tab-state';

describe('agents tab state', () => {
  it('parses the three tabs and falls back to agents', () => {
    expect(parseAgentsTab('mcp')).toBe('mcp');
    expect(parseAgentsTab('models')).toBe('models');
    expect(parseAgentsTab('agents')).toBe('agents');
    expect(parseAgentsTab(null)).toBe('agents');
    expect(parseAgentsTab('connectors')).toBe('agents');
    expect(parseAgentsTab('ai')).toBe('agents');
  });

  it('keeps the plain address for the default tab and drops the MCP section keys with it', () => {
    const url = new URL('https://x/ko/agents/?tab=mcp&mcp=connectors&install=abc&guides=off');
    expect(buildAgentsTabHref('agents', url)).toBe('/ko/agents/?guides=off');
    expect(buildAgentsTabHref('agents', new URL('https://x/ko/agents/'))).toBe('/ko/agents/');
  });

  it('writes the MCP tab beside the other keys', () => {
    const url = new URL('https://x/ko/agents/?guides=off');
    expect(buildAgentsTabHref('mcp', url)).toBe('/ko/agents/?guides=off&tab=mcp');
  });

  it('writes the models tab and drops the MCP-only keys on the way', () => {
    const url = new URL('https://x/ko/agents/?tab=mcp&mcp=connectors&install=abc&guides=off');
    expect(buildAgentsTabHref('models', url)).toBe('/ko/agents/?tab=models&guides=off');
  });

  it('the models address every door uses is the one this parser reads', () => {
    expect(parseAgentsTab(firstSearchText(addressSearch(AGENTS_MODELS_ADDRESS)[AGENTS_TAB_PARAM]) ?? null)).toBe('models');
    expect(screenPathOf(AGENTS_MODELS_ADDRESS)).toBe(screenPathOf(DESTINATION_ADDRESS.agents));
  });

  it('the MCP connectors address every door uses opens the MCP tab', () => {
    expect(parseAgentsTab(firstSearchText(addressSearch(MCP_CONNECTORS_ADDRESS)[AGENTS_TAB_PARAM]) ?? null)).toBe('mcp');
    expect(screenPathOf(MCP_CONNECTORS_ADDRESS)).toBe(screenPathOf(DESTINATION_ADDRESS.agents));
  });
});
