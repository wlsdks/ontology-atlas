import { describe, expect, it } from 'vitest';

import { textOfAddress } from '@/shared/lib/navigation/app-address';
import { parseSearch } from '@/shared/lib/navigation/atlas-search';

import { retiredSetupViewTarget } from './retired-setup-view';

const at = (query: string, hash = '') => {
  const target = retiredSetupViewTarget(parseSearch(query), hash);
  return target ? textOfAddress(target) : null;
};

describe('the retired Harness › Setup address', () => {
  it('opens Agent setup on the section it named', () => {
    expect(at('view=setup')).toBe('/agents/');
    expect(at('view=setup&tab=models')).toBe('/agents/?tab=models');
    expect(at('view=setup&tab=mcp&mcp=connectors&install=abc')).toBe('/agents/?tab=mcp&mcp=connectors&install=abc');
    expect(at('view=setup&tab=models&returnTo=changes', 'connect')).toBe('/agents/?tab=models&returnTo=changes#connect');
  });

  it("drops Harness's own keys and leaves every other Harness view in place", () => {
    expect(at('view=setup&subject=x&tab=agents')).toBe('/agents/?tab=agents');
    expect(at('view=context')).toBeNull();
    expect(at('view=improve&tab=models')).toBeNull();
    expect(at('')).toBeNull();
  });
});
