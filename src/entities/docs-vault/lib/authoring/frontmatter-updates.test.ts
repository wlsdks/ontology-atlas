import { describe, expect, it } from 'vitest';
import { applyFrontmatterUpdates } from './frontmatter-updates';
import { parseFrontmatter } from '@/shared/lib/vault-document/parse-frontmatter';

describe('quoted mapping updates', () => {
  it('retains indented malformed source after an unrelated scalar edit', () => {
    const source = '---\n"title": Old\n  "bad\\q": keep this source\n---\n\nBody';
    const updated = applyFrontmatterUpdates(source, { title: 'New' });
    expect(updated).toBe('---\ntitle: New\n  "bad\\q": keep this source\n---\n\nBody');
    expect(parseFrontmatter(updated).diagnostics).toHaveLength(1);
  });

  it('replaces a complete block across blank lines without dropping the next field', () => {
    const source = '---\nnote: |-\n  First\n\n  Last\ntitle: Kept\n---\n\nBody';
    const updated = applyFrontmatterUpdates(source, { note: 'New' });
    expect(parseFrontmatter(updated)).toEqual({ frontmatter: { note: 'New', title: 'Kept' }, body: '\nBody' });
    expect(updated).not.toContain('Last');
  });

  it('edits a quoted key beside a flow mapping', () => {
    const updated = applyFrontmatterUpdates('---\n"title": "Old"\nlabels: { value: "001" }\n---\n\nBody', { title: 'New' });
    expect(parseFrontmatter(updated)).toEqual({ frontmatter: { title: 'New', labels: { value: '001' } }, body: '\nBody' });
  });

  it('replaces a decoded key once and preserves unrelated malformed source', () => {
    const source = '---\n"title": Old\n"bad\\q": kept\n---\n\nBody';
    const updated = applyFrontmatterUpdates(source, { title: 'New' });
    expect(updated).toBe('---\ntitle: New\n"bad\\q": kept\n---\n\nBody');
  });

  it('preserves quoted keys and scalar types over repeated edits', () => {
    const updates = { 'a:b': { 'x,y': '001', empty: '', flag: 'false', 'key\\name': 'C:\\new\\tools, x' } };
    let source = '---\n"a:b": old\n---\n\nBody';
    for (let round = 0; round < 3; round += 1) {
      source = applyFrontmatterUpdates(source, updates);
      expect(parseFrontmatter(source)).toEqual({ frontmatter: updates, body: '\nBody' });
    }
  });
});


/** With BOM or CRLF sources a key is updated, not duplicated by a trailing `\r`. */
describe('BOM and CRLF sources', () => {
  it('updates a key and keeps CRLF line endings', () => {
    const raw = '---\r\nkind: capability\r\ntitle: 옛 제목\r\n---\r\n본문\r\n';
    const next = applyFrontmatterUpdates(raw, { title: '새 제목' });
    const titleLines = next.split(/\r?\n/).filter((l) => l.startsWith('title:'));
    expect(titleLines).toEqual(['title: 새 제목']);
    expect(next.includes('\r\n')).toBe(true);
  });

  it('updates frontmatter behind a BOM instead of adding a new block', () => {
    const raw = '﻿---\nkind: capability\ntitle: 옛 제목\n---\n본문\n';
    const next = applyFrontmatterUpdates(raw, { title: '새 제목' });
    expect(next.startsWith('﻿')).toBe(true);
    expect(next).toContain('kind: capability');
    const titleLines = next.split('\n').filter((l) => l.startsWith('title:'));
    expect(titleLines).toEqual(['title: 새 제목']);
  });
});

/** A key is a line at the frontmatter's margin; the lines indented under it are its value. */
describe('keys at the frontmatter margin', () => {
  const files = [
    '---\ntitle: Top\nsteps:\n  - id: a\n    title: Nested\n    description: Deep\n---\n\nBody',
    '---\nsteps:\n  - id: a\n    title: Nested\ntitle: Top\n---\n\nBody',
    '---\n  title: Indented\n  labels:\n    en: Map\n  description: Old\n---\n\nBody',
    '---\n  title: T\nkind: k\n  nested: n\ndescription: d\n---\n\nBody',
    '---\nkind: capability\n  description: stray\ntitle: T\n---\n\nBody',
    '---\ndescription: |\n  one\n  two\ntitle: T\n---\n\nBody',
    '---\nkind: k\nblocks:\n- id: a\n  title: Nested\n- id: b\ntitle: T\n---\n\nBody',
    '---\ndescription: |\n  Some text.\nlabels:\n  en: Map\n  # ko: later\nkind: k\n---\n\nBody',
    '---\ndescription: |\n  Some text.\nlabels:\n  # later\nkind: k\n---\n\nBody',
    '---\ndescription: This capability does X and\n  continues on the next line.\ntitle: T\n---\n\nBody',
    '---\ntitle: T\nlabels:\n  en: Map\n- x: y\n---\n\nBody',
  ];
  const changes: Array<[string, string | string[] | null]> = [
    ['title', 'New'],
    ['title', null],
    ['description', 'Fresh'],
    ['description', null],
    ['blocks', ['x']],
    ['blocks', null],
    ['labels', null],
    ['description', 'one\ntwo'],
    ['kind', 'a\nb'],
  ];
  const without = (frontmatter: Record<string, unknown>, key: string) =>
    Object.fromEntries(Object.entries(frontmatter).filter(([held]) => held !== key));

  it.each(files)('reads back each change as made and every other key as before in %j', (file) => {
    for (const [key, value] of changes) {
      const updated = applyFrontmatterUpdates(file, { [key]: value });
      const read = parseFrontmatter(updated).frontmatter;
      expect(read[key], `${key} -> ${updated}`).toEqual(value ?? undefined);
      expect(without(read, key), `${key} -> ${updated}`).toEqual(without(parseFrontmatter(file).frontmatter, key));
    }
  });

  it('replaces a key at its own column and removes the lines indented under it', () => {
    expect(applyFrontmatterUpdates('---\n  title: Old\n  kind: k\n---\n\nBody', { title: 'New' }))
      .toBe('---\n  title: New\n  kind: k\n---\n\nBody');
    expect(applyFrontmatterUpdates('---\ntitle: T\nsteps:\n  - id: a\n    kind: x\nslug: s\n---\n\nBody', { steps: null, kind: 'k' }))
      .toBe('---\ntitle: T\nslug: s\nkind: k\n---\n\nBody');
  });
});
