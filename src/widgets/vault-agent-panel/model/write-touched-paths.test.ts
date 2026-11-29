import { describe, expect, it } from 'vitest';

import { writeTouchedPaths } from './write-touched-paths';

describe('writeTouchedPaths', () => {
  it('names the Markdown file of every node a write touches, splitting on either separator', () => {
    expect(writeTouchedPaths('patch_concept', { slug: 'capabilities\\pay' })).toEqual(['capabilities/pay.md']);
    expect(writeTouchedPaths('patch_concept', { patches: [{ slug: 'a/b' }, { slug: 'c/d' }] })).toEqual(['a/b.md', 'c/d.md']);
    expect(writeTouchedPaths('add_relations', { relations: [{ from: 'a/b', to: 'c/d' }, { from: 'a/b', to: 'e/f' }] }))
      .toEqual(['a/b.md', 'c/d.md', 'e/f.md']);
    expect(writeTouchedPaths('connect_project_source', { projectSlug: 'p' })).toEqual(['p.md', '.ontology-atlas/project-sources.json']);
    expect(writeTouchedPaths('finalize_project_meaning', { projectSlug: 'p' })).toEqual(['p.md', '.ontology-atlas/project-meaning.json']);
  });

  it('names nothing when an argument leaves a file unnamed or climbs out', () => {
    expect(writeTouchedPaths('add_concepts', { concepts: [{ slug: 'a/b' }, { title: 'No slug' }] })).toBeNull();
    expect(writeTouchedPaths('patch_concept', { slug: 'a/../b' })).toBeNull();
    expect(writeTouchedPaths('patch_concept', { slug: 'a\\..\\b' })).toBeNull();
    expect(writeTouchedPaths('add_relations', { relations: [] })).toBeNull();
    expect(writeTouchedPaths('delete_concept', { slug: 'a/b' })).toBeNull();
  });
});
