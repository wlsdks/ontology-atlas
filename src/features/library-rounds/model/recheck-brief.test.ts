import { describe, expect, it } from 'vitest';

import { buildRecheckBrief } from './recheck-brief';

describe('buildRecheckBrief', () => {
  it('stays read-only: no ontology write and no file change', () => {
    const brief = buildRecheckBrief({ vaultRoot: '/v', locale: 'en', concepts: [{ slug: 'capabilities/a', text: 'A.', source: null, files: [] }] });
    expect(brief).toContain('Do not call add_concepts, add_relations, patch_concept');
    expect(brief).toContain('Do not edit, create, rename, delete or commit any file.');
  });

  it('names the connected code folder of a concept, and no folder for one whose code is around the map', () => {
    const concept = { slug: 'capabilities/a', text: 'A.', files: [] };
    const folder = 'Its code is in the folder `/work/code`';
    expect(buildRecheckBrief({ vaultRoot: '/v', locale: 'en', concepts: [{ ...concept, source: '/work/code' }] })).toContain(folder);
    expect(buildRecheckBrief({ vaultRoot: '/v', locale: 'en', concepts: [{ ...concept, source: null }] })).not.toContain('Its code is in the folder');
  });
});
