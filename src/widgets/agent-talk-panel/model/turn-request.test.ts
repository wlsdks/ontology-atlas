import { describe, expect, it } from 'vitest';

import { turnRequestOf } from './turn-request';

const asked = (toolKind: string) => turnRequestOf({ title: 'Edit a note', toolKind, filePath: '/work/atlas/a.md', reviewKind: 'permission' }, '/work/atlas');

describe('what a waiting request is about to do', () => {
  it('names the act and the file below the folder', () => {
    expect(asked(' Edit ')).toEqual({ action: 'edit', target: 'a.md', namesFile: true });
  });

  it('says unknown for a kind it does not know, also when every object has that name', () => {
    for (const kind of ['something-new', 'constructor', 'toString']) expect(asked(kind), kind).toEqual({ action: 'unknown', target: 'Edit a note' });
  });
});
