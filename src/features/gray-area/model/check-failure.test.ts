import { describe, expect, it } from 'vitest';
import { checkFailure, endsByConnecting } from './check-failure';
import type { CheckStop } from './tauri-gray-area';

const leftOut = [{ slug: 'capabilities/broken', reason: 'missing-uid' as const }];
const failureOf = (why: CheckStop['why'], left: CheckStop['leftOut'] = []) => checkFailure({ why, leftOut: left });

describe('why a check gave no answer', () => {
  it.each([
    ['binding-missing', 'unconnected'],
    ['source-missing', 'folderGone'],
    ['source-unavailable', 'code'],
    ['reader-refused', 'ontology'],
    ['vault-limit', 'tooLarge'],
    ['changed-during-read', 'changed'],
    ['scope-limit', 'scopeTooLarge'],
    ['unsupported-platform', 'platform'],
    ['source-rejected', 'folderRefused'],
    ['reader-unavailable', 'program'],
    // Nothing told is no reason to send a person after their code folder.
    ['unexplained', 'unknown'],
    ['bridge-broken', 'unknown'],
  ] as const)('reads %s as being about %s', (why, failure) => {
    expect(failureOf(why).failure).toBe(failure);
  });

  it('offers to connect only where connecting ends the failure', () => {
    expect((['binding-missing', 'binding-ambiguous', 'binding-identity-changed', 'source-missing'] as const).map((why) => endsByConnecting(failureOf(why).failure))).toEqual([true, true, true, true]);
    expect((['source-unavailable', 'binding-record-invalid', 'git-unavailable', 'unexplained'] as const).map((why) => endsByConnecting(failureOf(why).failure))).toEqual([false, false, false, false]);
  });

  it('blames the left-out documents for a scope they leave unreadable, and names them beside any other reason', () => {
    expect(failureOf('scope-invalid', leftOut)).toEqual({ failure: 'documents', leftOut });
    expect(failureOf('scope-limit', leftOut)).toEqual({ failure: 'scopeTooLarge', leftOut });
    expect(failureOf('scope-invalid')).toEqual({ failure: 'scope', leftOut: [] });
  });
});
