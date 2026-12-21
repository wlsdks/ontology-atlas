import { describe, expect, it } from 'vitest';

import { buildRecheckBrief } from './recheck-brief';

describe('buildRecheckBrief', () => {
  it('stays read-only: no ontology write and no file change', () => {
    const brief = buildRecheckBrief({ vaultRoot: '/v', locale: 'en', concepts: [{ slug: 'capabilities/a', text: 'A.', files: [] }] });
    expect(brief).toContain('Do not call add_concepts, add_relations, patch_concept');
    expect(brief).toContain('Do not edit, create, rename, delete or commit any file.');
  });
});
