import { describe, expect, it } from 'vitest';

import { bodyStartOffset, stripFrontmatterBlock } from './document-prose';

describe('bodyStartOffset', () => {
  it('lands on the first prose line after the frontmatter and its blank lines', () => {
    const content = '---\nkind: capability\n---\n\n# Title\n';
    expect(content.slice(bodyStartOffset(content))).toBe('# Title\n');
  });

  it('starts at the top of a document without frontmatter', () => {
    expect(bodyStartOffset('# Title')).toBe(0);
  });
});

describe('stripFrontmatterBlock', () => {
  it('drops a leading frontmatter block only', () => {
    expect(stripFrontmatterBlock('---\nkind: domain\n---\n# Body\n---\nrule')).toBe('# Body\n---\nrule');
    expect(stripFrontmatterBlock('# Body')).toBe('# Body');
  });
});
