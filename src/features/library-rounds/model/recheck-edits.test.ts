import { describe, expect, it } from 'vitest';

import { acceptableEdits, withEdits } from './recheck-edits';

const TEXT = '---\ntitle: One lock\n---\n\n# Lock\n\nOne lock for each session.\n\n- Reads wait.\n- Reads wait not.\n';

describe('withEdits', () => {
  it('replaces words of the body and leaves the frontmatter alone', () => {
    expect(withEdits(TEXT, [{ passage: 'One lock', replacement: 'Two locks' }])).toBe(TEXT.replace('One lock for', 'Two locks for'));
  });

  it('makes no edit in code', () => {
    expect(withEdits(`${TEXT}\n~~~\nlock();\n~~~\n`, [{ passage: 'lock();', replacement: 'unlock();' }])).toBeNull();
  });

  it('makes no edit at all when one passage is gone or stands twice', () => {
    expect(withEdits(TEXT, [{ passage: 'One lock for each session.', replacement: 'x' }, { passage: 'gone', replacement: 'y' }])).toBeNull();
    expect(withEdits(TEXT, [{ passage: 'Reads wait', replacement: 'x' }])).toBeNull();
  });

  it('makes each edit on the text as it was read, so one never lands in the words of another', () => {
    expect(withEdits(TEXT, [{ passage: 'each session', replacement: 'each lock' }, { passage: 'One lock', replacement: 'A session' }])).toBe(TEXT.replace('One lock for each session', 'A session for each lock'));
    expect(withEdits(TEXT, [{ passage: 'One lock for each', replacement: 'x' }, { passage: 'each session', replacement: 'y' }])).toBeNull();
  });
});

describe('acceptableEdits', () => {
  it('takes a bullet without its mark', () => {
    expect(acceptableEdits(TEXT, [{ passage: '- Reads wait.', replacement: '- Reads go on.' }])).toEqual([{ passage: 'Reads wait.', replacement: 'Reads go on.' }]);
  });

  it('refuses a heading, more than one block, a passage that is not there and what is no edit', () => {
    const answered = [{ passage: '# Lock', replacement: '# Locks' }, { passage: 'One lock for each session.', replacement: 'a\n\nb' }, { passage: 'gone', replacement: 'x' }, null, { passage: 1 }];
    expect(acceptableEdits(TEXT, answered)).toEqual([]);
    expect(acceptableEdits(TEXT, 'none')).toEqual([]);
  });

  it.each([
    ['a heading behind a bullet', 'Reads wait.', '- # Pays'],
    ['a fence behind a bullet', 'Reads wait.', '- ```'],
    ['a comment', 'Reads wait.', 'Reads <!-- wait'],
    ['words of a heading', 'Lock', 'Locks'],
    ['a character that turns the text round', 'Reads wait.', 'Reads \u202Ewait.'],
    ['a character nobody sees', 'Reads wait.', 'Reads\u200B wait.'],
    ['a selector nobody sees', 'Reads wait.', 'Reads\uFE01 wait.'],
  ])('refuses %s', (_what, passage, replacement) => {
    expect(acceptableEdits(TEXT, [{ passage, replacement }])).toEqual([]);
  });

  it('refuses words that stand in code or in a comment', () => {
    const text = '---\ntitle: A\n---\n\nPays.\n\n```\nin code\n```\n\n<!--\nin a comment\n-->\nAfter both.\n';
    const edits = ['in code', 'in a comment', 'After both.'].map((passage) => ({ passage, replacement: `${passage} x` }));
    expect(acceptableEdits(text, edits)).toEqual([edits[2]]);
  });

  it('keeps the first of two that share words', () => {
    const edits = [{ passage: 'One lock for each session.', replacement: 'Two locks.' }, { passage: 'each session', replacement: 'each lock' }];
    expect(acceptableEdits(TEXT, edits)).toEqual([edits[0]]);
  });
});
