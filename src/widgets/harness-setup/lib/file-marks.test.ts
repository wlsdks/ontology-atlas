import { describe, expect, it } from 'vitest';

import { FILE_MARKS_MAX, fileMarkKind, fileMarks, markCounts, type ProblemKinds } from './file-marks';

const none: ProblemKinds = new Map();

const file = (key: string, extra: Partial<Parameters<typeof fileMarkKind>[0]> = {}) => ({
  key,
  hasContent: true,
  bytes: 10,
  ...extra,
});

describe('fileMarks', () => {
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

  it('keeps a slot for a category with nothing in it', () => {
    expect(fileMarks([], none)).toEqual({ marks: ['slot'], overflow: 0 });
  });

  it(`stops at ${FILE_MARKS_MAX} marks and counts the rest, never hiding a problem`, () => {
    const items = Array.from({ length: 20 }, (_, index) => file(`k${index}`));
    items[19] = file('k19', { hookStatus: 'missing' });
    const result = fileMarks(items, none);
    expect(result.marks).toHaveLength(FILE_MARKS_MAX);
    expect(result.overflow).toBe(8);
    expect(result.marks[0]).toBe('missing');
  });

  it('pads plain marks up to a count the report does not list', () => {
    expect(fileMarks([file('a')], none, 3).marks).toEqual(['filled', 'filled', 'filled']);
  });

  it('counts the marks a cell names in words', () => {
    const items = [file('a', { differsFrom: 'codex' }), file('b', { bytes: 0 }), file('c'), file('d', { differsFrom: 'claude-code' })];
    expect(markCounts(items, none)).toEqual({ split: 2, empty: 1 });
  });
});
