import { describe, expect, it } from 'vitest';

import { folderPreview } from './folder-preview';

const paths = (lines: ReturnType<typeof folderPreview>) => lines.flatMap((line) => line.paths);

describe('the preview of a new folder', () => {
  it('shows an organization folder its shape file and sources, and no starter concepts', () => {
    expect(paths(folderPreview('organization', 'map'))).toEqual(['organization/_template.md', 'sources/']);
  });

  it('shows an empty ontology its starter concepts and agent guides', () => {
    const shown = paths(folderPreview('empty', 'map'));
    expect(shown).toEqual(expect.arrayContaining(['README.md', 'project.md', 'AGENTS.md', 'CLAUDE.md', '.claude/skills/', 'sources/']));
    expect(shown).not.toContain('wiki/_template.md');
  });

  it('adds the wiki page shape only when the folder holds a wiki', () => {
    expect(paths(folderPreview('empty', 'wiki'))).toContain('wiki/_template.md');
    expect(paths(folderPreview('empty', 'wiki'))).not.toContain('project.md');
    expect(paths(folderPreview('empty', 'both'))).toEqual(expect.arrayContaining(['project.md', 'wiki/_template.md']));
  });
});
