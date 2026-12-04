import { describe, expect, it } from 'vitest';

import { OUTSIDE_ORGANIZATION, readSourcesScope } from './read-sources-scope';

describe('readSourcesScope', () => {
  it('refuses a write elsewhere in the folder, in either separator', () => {
    expect(readSourcesScope({ filePath: '/Users/me/acme/sources/notes.md', toolKind: 'edit' }, '/Users/me/acme')).toEqual({ reject: OUTSIDE_ORGANIZATION });
    expect(readSourcesScope({ filePath: 'C:\\acme\\wiki\\a.md', toolKind: 'edit' }, 'C:\\acme\\')).toEqual({ reject: OUTSIDE_ORGANIZATION });
  });

  it('leaves organization documents to the judge, a path outside the folder and a read to the app', () => {
    expect(readSourcesScope({ filePath: '/Users/me/acme/organization/roles/a.md', toolKind: 'edit' }, '/Users/me/acme')).toBeNull();
    expect(readSourcesScope({ filePath: 'C:\\acme\\Organization\\roles\\a.md', toolKind: 'edit' }, 'C:\\acme')).toBeNull();
    expect(readSourcesScope({ filePath: '/tmp/elsewhere.md', toolKind: 'edit' }, '/Users/me/acme')).toBeNull();
    expect(readSourcesScope({ filePath: '/Users/me/acme/sources/notes.md', toolKind: 'read' }, '/Users/me/acme')).toBeNull();
  });
});
