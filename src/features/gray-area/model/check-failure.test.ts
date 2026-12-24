import { describe, expect, it } from 'vitest';
import { checkFailure, endsByConnecting } from './check-failure';

const leftOut = [{ slug: 'capabilities/broken', reason: 'missing-uid' as const }];

describe('why a check gave no answer', () => {
  it.each([
    ['binding_missing', 'unconnected'],
    ['source_missing', 'folderGone'],
    ['source_unavailable', 'code'],
    ['reader_refused', 'ontology'],
    ['vault_limit', 'tooLarge'],
    ['changed_during_read', 'changed'],
    ['scope_limit', 'scopeTooLarge'],
    ['unsupported_platform', 'platform'],
    ['vault-root-rejected:home-directory', 'folderRefused'],
    [{ code: 'reader_unavailable', leftOut }, 'program'],
    // Nothing told is no reason to send a person after their code folder.
    ['a code nobody named', 'unknown'],
    [undefined, 'unknown'],
  ] as const)('reads %j as being about %s', (error, failure) => {
    expect(checkFailure(error).failure).toBe(failure);
  });

  it('offers to connect only where connecting ends the failure', () => {
    expect(['binding_missing', 'binding_ambiguous', 'binding_identity_changed', 'source_missing'].map((code) => endsByConnecting(checkFailure(code).failure))).toEqual([true, true, true, true]);
    expect(['source_unavailable', 'binding_record_invalid', 'git_unavailable', 'new_code'].map((code) => endsByConnecting(checkFailure(code).failure))).toEqual([false, false, false, false]);
  });

  it('blames the left-out documents for a scope they leave unreadable, and names them beside any other reason', () => {
    expect(checkFailure({ code: 'scope_invalid', leftOut })).toEqual({ failure: 'documents', leftOut });
    expect(checkFailure({ code: 'scope_limit', leftOut })).toEqual({ failure: 'scopeTooLarge', leftOut });
    expect(checkFailure('scope_invalid')).toEqual({ failure: 'scope', leftOut: [] });
  });
});
