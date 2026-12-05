import { describe, expect, it } from 'vitest';

import { OUTSIDE_ORGANIZATION, organizationTurnScope } from './organization-turn-scope';

describe('organizationTurnScope', () => {
  it('refuses a write elsewhere in the folder, in either separator', () => {
    expect(organizationTurnScope({ filePath: '/Users/me/acme/sources/notes.md', toolKind: 'edit' }, '/Users/me/acme')).toEqual({ reject: OUTSIDE_ORGANIZATION });
    expect(organizationTurnScope({ filePath: 'C:\\acme\\wiki\\a.md', toolKind: 'edit' }, 'C:\\acme\\')).toEqual({ reject: OUTSIDE_ORGANIZATION });
  });

  it('leaves organization documents to the judge, a path outside the folder and a read to the app', () => {
    expect(organizationTurnScope({ filePath: '/Users/me/acme/organization/roles/a.md', toolKind: 'edit' }, '/Users/me/acme')).toBeNull();
    expect(organizationTurnScope({ filePath: 'C:\\acme\\Organization\\roles\\a.md', toolKind: 'edit' }, 'C:\\acme')).toBeNull();
    expect(organizationTurnScope({ filePath: '/tmp/elsewhere.md', toolKind: 'edit' }, '/Users/me/acme')).toBeNull();
    expect(organizationTurnScope({ filePath: '/Users/me/acme/sources/notes.md', toolKind: 'read' }, '/Users/me/acme')).toBeNull();
  });
});
