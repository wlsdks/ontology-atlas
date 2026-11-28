import { describe, expect, it } from 'vitest';

import { addressSearch } from '@/shared/lib/navigation/app-address';
import { firstSearchText } from '@/shared/lib/navigation/search-text';
import { MCP_CONNECTORS_ADDRESS } from '@/shared/config/destinations';

import { MCP_SECTION_PARAM, parseMcpTab } from './mcp-tab-state';

describe('mcp tab section state', () => {
  it('the MCP connectors address every door uses lands on the connectors group', () => {
    expect(parseMcpTab(firstSearchText(addressSearch(MCP_CONNECTORS_ADDRESS)[MCP_SECTION_PARAM]) ?? null)).toBe('connectors');
  });
});
