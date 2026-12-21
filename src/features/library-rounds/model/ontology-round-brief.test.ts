import { describe, expect, it } from 'vitest';

import { buildOntologyRoundBrief } from './ontology-round-brief';

describe('ontology round brief', () => {
  it('carries the focus, the tools it reads with, and the closing token', () => {
    const brief = buildOntologyRoundBrief({
      vaultRoot: '/Users/probe/project',
      locale: 'ko',
      focus: 'source binding gaps',
    });

    expect(brief).toContain('source binding gaps');
    expect(brief).toContain('connection_info');
    expect(brief).toContain('query_ontology');
    expect(brief).toContain('review-only');
    expect(brief).toContain('add_concepts');
    expect(brief).toContain('connection_info.sameRoot');
  });

  /* A write-door code marks a measured repair; none marks the pass's own judgement. */
  it('names the write-door findings a proposal may answer', () => {
    const brief = buildOntologyRoundBrief({ vaultRoot: '/Users/probe/project', locale: 'en' });

    for (const finding of [
      'definition-missing',
      'boundary-missing',
      'uncertainty-missing',
      'epistemic-exclusion',
      'folder-only-evidence',
      'slug-outside-kind-folder',
    ]) {
      expect(brief).toContain(finding);
    }
  });

  it('stays read-only', () => {
    expect(buildOntologyRoundBrief({ vaultRoot: '/Users/probe/project', locale: 'en' })).toContain('Do not call add_concept, add_concepts');
  });
});
