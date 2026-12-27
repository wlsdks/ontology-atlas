import { describe, expect, it } from 'vitest';

import { allowEffect, answeredKey, permissionBodyKey, permissionTitleKey } from './permission-wording';

describe('permissionTitleKey', () => {
  const base = { ontologyWrite: false, serverConsent: false, locality: 'elsewhere', intent: 'read' } as const;

  it('puts an ontology write first, then a server consent, then where the file lies', () => {
    expect(permissionTitleKey({ ...base, ontologyWrite: true, serverConsent: true, locality: 'inside-folder' })).toBe('ontologyWriteTitle');
    expect(permissionTitleKey({ ...base, serverConsent: true, locality: 'inside-folder' })).toBe('consentTitle');
    expect(permissionTitleKey({ ...base, locality: 'inside-folder' })).toBe('insideFolderTitle');
    expect(permissionTitleKey({ ...base, locality: 'inside-project' })).toBe('insideProjectTitle');
    expect(permissionTitleKey(base)).toBe('title');
  });

  it('calls a command a command, and leaves every other title as it was', () => {
    expect(permissionTitleKey({ ...base, command: true })).toBe('commandTitle');
    expect(permissionTitleKey({ ...base, command: false })).toBe('title');
    expect(permissionTitleKey({ ...base, command: true, ontologyWrite: true })).toBe('ontologyWriteTitle');
    expect(permissionTitleKey({ ...base, command: true, serverConsent: true })).toBe('consentTitle');
    expect(permissionTitleKey({ ...base, command: true, locality: 'inside-folder' })).toBe('insideFolderTitle');
    expect(permissionTitleKey({ ...base, command: true, locality: 'inside-project' })).toBe('insideProjectTitle');
  });

  it('says a write to the project\'s code changes it, never that it looks at it', () => {
    const inside = { ...base, locality: 'inside-project' } as const;
    expect(permissionTitleKey({ ...inside, intent: 'edit' })).toBe('changeInsideProjectTitle');
    expect(permissionTitleKey({ ...inside, intent: 'delete' })).toBe('changeInsideProjectTitle');
    expect(permissionTitleKey({ ...inside, intent: 'unknown' })).toBe('reachInsideProjectTitle');
  });
});

describe('permissionBodyKey', () => {
  const base = { ontologyWrite: false, executionBlocked: false, reviewReady: false, serverConsent: false, locality: 'elsewhere' } as const;

  it('never calls an ontology write verified unless the review basis is ready', () => {
    expect(permissionBodyKey({ ...base, ontologyWrite: true, reviewReady: true })).toBe('ontologyWriteBody');
    expect(permissionBodyKey({ ...base, ontologyWrite: true })).toBe('ontologyWriteUnverifiedBody');
  });

  it('says the folder does not match before anything else about an ontology write', () => {
    expect(permissionBodyKey({ ...base, ontologyWrite: true, reviewReady: true, executionBlocked: true })).toBe('taskReview.rootMismatchBody');
    expect(permissionBodyKey({ ...base, ontologyWrite: true, executionBlocked: undefined })).toBe('ontologyWriteUnverifiedBody');
  });

  it('falls to a server consent, then to where the file lies', () => {
    expect(permissionBodyKey({ ...base, serverConsent: true, locality: 'inside-folder' })).toBe('consentBody');
    expect(permissionBodyKey({ ...base, locality: 'inside-folder' })).toBe('insideFolderBody');
    expect(permissionBodyKey({ ...base, locality: 'inside-project' })).toBe('insideProjectBody');
    expect(permissionBodyKey(base)).toBe('body');
  });

  it('gives a command its own sentence, and leaves every other body as it was', () => {
    expect(permissionBodyKey({ ...base, command: true })).toBe('commandBody');
    expect(permissionBodyKey({ ...base, command: false })).toBe('body');
    expect(permissionBodyKey({ ...base, command: true, ontologyWrite: true, reviewReady: true })).toBe('ontologyWriteBody');
    expect(permissionBodyKey({ ...base, command: true, serverConsent: true })).toBe('consentBody');
    expect(permissionBodyKey({ ...base, command: true, locality: 'inside-folder' })).toBe('insideFolderBody');
    expect(permissionBodyKey({ ...base, command: true, locality: 'inside-project' })).toBe('insideProjectBody');
  });
});

describe('answeredKey', () => {
  const base = { answered: 'allow', failed: false, targetName: 'refund', ontologyWrite: true } as const;

  it('says nothing before an answer and reports a failed send whatever was chosen', () => {
    expect(answeredKey({ ...base, answered: null })).toBeNull();
    expect(answeredKey({ ...base, failed: true })).toBe('answered.failed');
    expect(answeredKey({ ...base, answered: 'reject', failed: true })).toBe('answered.failed');
  });

  it('names the target only for an ontology write that has one', () => {
    expect(answeredKey(base)).toBe('answered.allowNamed');
    expect(answeredKey({ ...base, targetName: null })).toBe('answered.allow');
    expect(answeredKey({ ...base, ontologyWrite: false })).toBe('answered.allow');
    expect(answeredKey({ ...base, answered: 'reject' })).toBe('answered.rejectNamed');
    expect(answeredKey({ ...base, answered: 'reject', targetName: null })).toBe('answered.rejectWrite');
    expect(answeredKey({ ...base, answered: 'reject', ontologyWrite: false })).toBe('answered.reject');
    expect(answeredKey({ ...base, answered: 'reject', targetName: null, ontologyWrite: false })).toBe('answered.reject');
  });

  it('keeps the two rare answers apart', () => {
    expect(answeredKey({ ...base, answered: 'correct' })).toBe('answered.correct');
    expect(answeredKey({ ...base, answered: 'always' })).toBe('answered.always');
  });
});

describe('allowEffect', () => {
  it('describes a batch only when more than one item is asked for', () => {
    expect(allowEffect({ itemCount: 3 }, 'x')).toEqual({ kind: 'batch', count: 3 });
    expect(allowEffect({ itemCount: 1 }, 'x')).toEqual({ kind: 'named', name: 'x' });
    expect(allowEffect(null, 'x')).toEqual({ kind: 'named', name: 'x' });
    expect(allowEffect({ itemCount: 1 }, null)).toEqual({ kind: 'plain' });
  });
});
