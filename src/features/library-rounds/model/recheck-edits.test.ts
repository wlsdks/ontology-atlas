import { describe, expect, it } from 'vitest';

import { acceptableEdits, withEdits } from './recheck-edits';

const TEXT = '---\ntitle: One lock\n---\n\n# Lock\n\nOne lock for each session.\n\n- Reads wait.\n- Reads wait not.\n';

describe('withEdits', () => {
  it('replaces words of the body and leaves the frontmatter alone', () => {
    expect(withEdits(TEXT, [{ passage: 'One lock', replacement: 'Two locks' }])).toBe(TEXT.replace('One lock for', 'Two locks for'));
  });

  it('makes no edit at all when one passage is gone or stands twice', () => {
    expect(withEdits(TEXT, [{ passage: 'One lock for each session.', replacement: 'x' }, { passage: 'gone', replacement: 'y' }])).toBeNull();
    expect(withEdits(TEXT, [{ passage: 'Reads wait', replacement: 'x' }])).toBeNull();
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
});
