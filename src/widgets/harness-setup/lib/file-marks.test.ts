import { describe, expect, it } from 'vitest';

import { fileMarkKind, type ProblemKinds } from './file-marks';

const none: ProblemKinds = new Map();

const file = (key: string, extra: Partial<Parameters<typeof fileMarkKind>[0]> = {}) => ({
  key,
  hasContent: true,
  bytes: 10,
  ...extra,
});

describe('fileMarkKind', () => {
  it('draws one mark per item, by kind', () => {
    const problems: ProblemKinds = new Map([['file:AGENTS.md', 'codex-cap'], ['hook:gone', 'hook-missing']]);
    expect(fileMarkKind(file('a'), problems)).toBe('filled');
    expect(fileMarkKind(file('a', { hasContent: false }), problems)).toBe('empty');
    expect(fileMarkKind(file('a', { bytes: 0 }), problems)).toBe('empty');
    expect(fileMarkKind(file('a', { hookStatus: 'missing', bytes: null, hasContent: false }), problems)).toBe('missing');
    expect(fileMarkKind(file('hook:gone'), problems)).toBe('missing');
    expect(fileMarkKind(file('file:AGENTS.md'), problems)).toBe('over');
    expect(fileMarkKind(file('a', { differsFrom: 'codex' }), problems)).toBe('split');
  });

  it('never calls a command or a script empty: it has no file to be empty', () => {
    expect(fileMarkKind(file('script:lint', { bytes: null, hasContent: false }), none)).toBe('filled');
  });
});
