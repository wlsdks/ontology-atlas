import { describe, expect, it } from 'vitest';

import type { ConceptRow, DocumentRow, TreeRow } from '@/shared/lib/open-vault/open-vault-protocol';
import { createMirrorMemory, mirrorOf } from './folder-mirror';
import { EMPTY_HELD_LISTS, type HeldLists } from './held-lists';

const doc = (slug: string, mtime = Date.UTC(2026, 0, 2)): DocumentRow => ({
  slug,
  path: `${slug}.md`,
  title: slug,
  tags: [],
  frontmatter: { kind: 'domain' },
  linksOut: [],
  mtime,
});
const concept = (id: string): ConceptRow =>
  ({ id, title: id, kind: 'domain', source: id, hasOwnDocument: true, projectIds: [] }) as unknown as ConceptRow;
const treeRow = (path: string, type: TreeRow['type'] = 'doc'): TreeRow => ({ name: path.split('/').pop()!, path, type });

const lists = (overrides: Partial<HeldLists>): HeldLists => ({ ...EMPTY_HELD_LISTS, ...overrides });

describe('the mirror screens read of the rows Rust sent', () => {
  it('makes today\'s document with its time also as ISO, and the tree under the folder\'s name', () => {
    const mirror = mirrorOf(
      lists({
        documents: [doc('domains/order')],
        tree: new Map([
          ['', [treeRow('domains', 'dir')]],
          ['domains', [treeRow('domains/order.md')]],
        ]),
      }),
      'vault',
      createMirrorMemory(),
    );

    expect(mirror.manifest.docs[0]).toMatchObject({ slug: 'domains/order', updatedAt: '2026-01-02T00:00:00.000Z' });
    expect(mirror.manifest.tree).toEqual({
      name: 'vault',
      path: '',
      type: 'dir',
      children: [{ name: 'domains', path: 'domains', type: 'dir', children: [{ name: 'order.md', path: 'domains/order.md', type: 'doc' }] }],
    });
  });

  it('keeps every object of a list no message changed, and the objects of rows that stayed', () => {
    const memory = createMirrorMemory();
    const a = doc('a');
    const order = concept('domain:order');
    const tree = new Map([['', [treeRow('a.md')]]]);
    const first = mirrorOf(lists({ documents: [a, doc('b')], concepts: [order], tree }), 'vault', memory);

    const savedB = doc('b', Date.UTC(2026, 0, 3));
    const second = mirrorOf({ ...first.lists, documents: [a, savedB] }, 'vault', memory);

    expect(second.ontology).toBe(first.ontology);
    expect(second.manifest.tree).toBe(first.manifest.tree);
    expect(second.manifest).not.toBe(first.manifest);
    expect(second.manifest.docs[0]).toBe(first.manifest.docs[0]);
    expect(second.manifest.docs[1]!.updatedAt).toBe('2026-01-03T00:00:00.000Z');
    expect(mirrorOf(second.lists, 'vault', memory).manifest).toBe(second.manifest);
  });

  it('says a folder with no concept has none to draw', () => {
    const mirror = mirrorOf(lists({ documents: [doc('notes/plain')] }), 'vault', createMirrorMemory());

    expect(mirror.ontology.nodes).toEqual([]);
    expect(mirror.ontology.warnings).toHaveLength(1);
  });
});
