import { describe, expect, it } from 'vitest';

import { isOutsideOrganization } from './organization-turn-scope';

describe('isOutsideOrganization', () => {
  it('is a write elsewhere in the folder, in either separator', () => {
    expect(isOutsideOrganization({ filePath: '/Users/me/acme/sources/notes.md', toolKind: 'edit' }, '/Users/me/acme')).toBe(true);
    expect(isOutsideOrganization({ filePath: 'C:\\acme\\wiki\\a.md', toolKind: 'edit' }, 'C:\\acme\\')).toBe(true);
  });

  it('is no organization document, no path outside the folder and no read', () => {
    expect(isOutsideOrganization({ filePath: '/Users/me/acme/organization/roles/a.md', toolKind: 'edit' }, '/Users/me/acme')).toBe(false);
    expect(isOutsideOrganization({ filePath: 'C:\\acme\\Organization\\roles\\a.md', toolKind: 'edit' }, 'C:\\acme')).toBe(false);
    expect(isOutsideOrganization({ filePath: '/tmp/elsewhere.md', toolKind: 'edit' }, '/Users/me/acme')).toBe(false);
    expect(isOutsideOrganization({ filePath: '/Users/me/acme/sources/notes.md', toolKind: 'read' }, '/Users/me/acme')).toBe(false);
  });
});
