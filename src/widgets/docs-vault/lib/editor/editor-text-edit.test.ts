import { describe, expect, it } from 'vitest';
import { bodyStartOffset, firstEmptySectionOffset, insertLinkEdit, lineRange, prefixLineEdit, stripFrontmatterBlock, wrapSelectionEdit } from './editor-text-edit';

describe('bodyStartOffset', () => {
  it('lands on the first prose line after the frontmatter and its blank lines', () => {
    const content = '---\nkind: capability\n---\n\n# Title\n';
    expect(content.slice(bodyStartOffset(content))).toBe('# Title\n');
  });

  it('starts at the top of a document without frontmatter', () => {
    expect(bodyStartOffset('# Title')).toBe(0);
  });
});

describe('firstEmptySectionOffset', () => {
  it.each([
    ['clear of both headings', '## Summary\n\n\n\n## Facts\n', 12],
    ['on the only blank line', '## Summary\n\n## Facts\n', 11],
    ['at the end of the file', '## Summary\n\n', 11],
    ['nowhere when the section holds words', '## Summary\n\nWords.\n', null],
    ['nowhere under a title with sections of its own', '# Refund\n\n## What it is\n', null],
  ])('writes %s', (_name, content, at) => {
    expect(firstEmptySectionOffset(content, 0)).toBe(at);
  });
});

describe('wrapSelectionEdit', () => {
  it('wraps the selection and selects the wrapped words', () => {
    expect(wrapSelectionEdit('say hello now', 4, 9, '**', 'text')).toEqual({
      content: 'say **hello** now',
      selectionStart: 6,
      selectionEnd: 11,
    });
  });

  it('wraps the placeholder when nothing is selected', () => {
    expect(wrapSelectionEdit('ab', 1, 1, '*', 'text')).toEqual({
      content: 'a*text*b',
      selectionStart: 2,
      selectionEnd: 6,
    });
  });
});

describe('prefixLineEdit', () => {
  it('prefixes the caret line, not the first line', () => {
    expect(prefixLineEdit('one\ntwo\nthree', 6, '- ')).toEqual({
      content: 'one\n- two\nthree',
      selectionStart: 8,
      selectionEnd: 8,
    });
  });

  it('prefixes the first line when the caret has no newline before it', () => {
    expect(prefixLineEdit('one', 0, '# ').content).toBe('# one');
  });
});

describe('insertLinkEdit', () => {
  it('turns the selection into link text and selects the url placeholder', () => {
    const edit = insertLinkEdit('see docs here', 4, 8, 'link');
    expect(edit.content).toBe('see [docs](url) here');
    expect(edit.content.slice(edit.selectionStart, edit.selectionEnd)).toBe('url');
  });

  it('uses the fallback text for an empty selection', () => {
    expect(insertLinkEdit('', 0, 0, 'link text').content).toBe('[link text](url)');
  });
});

describe('stripFrontmatterBlock', () => {
  it('drops a leading frontmatter block only', () => {
    expect(stripFrontmatterBlock('---\nkind: domain\n---\n# Body\n---\nrule')).toBe('# Body\n---\nrule');
    expect(stripFrontmatterBlock('# Body')).toBe('# Body');
  });
});

describe('lineRange', () => {
  it('spans one line without its break, and the last one when the file is shorter', () => {
    const text = 'one\ntwo\nthree';
    expect([1, 2, 3, 9].map((line) => text.slice(lineRange(text, line).start, lineRange(text, line).end))).toEqual(['one', 'two', 'three', 'three']);
  });
});
