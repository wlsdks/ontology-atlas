import { describe, expect, it } from 'vitest';
import { checkFailure } from './check-failure';

const leftOut = [{ slug: 'capabilities/broken', reason: 'missing-uid' as const }];

describe('why a check gave no answer', () => {
  it.each([
    ['source_unavailable', 'code'],
    ['binding_invalid', 'code'],
    ['reader_refused', 'ontology'],
    ['vault_limit', 'tooLarge'],
    ['changed_during_read', 'changed'],
    ['scope_limit', 'scopeTooLarge'],
    ['scope_no_code', 'noCode'],
    ['scope_invalid', 'scope'],
    ['unsupported_platform', 'platform'],
  ])('reads %s as %s', (code, failure) => {
    expect(checkFailure(code)).toEqual({ failure, leftOut: [] });
  });

  it('names the documents only when leaving them out is what emptied the scope', () => {
    expect(checkFailure({ code: 'scope_invalid', leftOut })).toEqual({ failure: 'documents', leftOut });
    expect(checkFailure({ code: 'scope_limit', leftOut })).toEqual({ failure: 'scopeTooLarge', leftOut });
    expect(checkFailure({ code: 'source_unavailable', leftOut })).toEqual({ failure: 'code', leftOut });
  });
});
