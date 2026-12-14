import { describe, expect, it } from 'vitest';

import { organizationScreenAt } from './OrganizationOnly';

describe('organizationScreenAt', () => {
  it('names the organization screen an address opens, by its rail key', () => {
    expect(organizationScreenAt('/ko/measures/')).toBe('measures');
    expect(organizationScreenAt('/en/organization-map/')).toBe('organizationMap');
    expect(organizationScreenAt('/en/organization')).toBe('organization');
    expect(organizationScreenAt('/ja/today/')).toBe('today');
  });

  it('names nothing for a screen every folder has', () => {
    expect(organizationScreenAt('/en/topology/')).toBeNull();
    expect(organizationScreenAt('/en/')).toBeNull();
  });
});
