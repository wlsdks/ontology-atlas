import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { heldFolderThroughRust, type HeldFile } from '@/tests/helpers/held-folder-through-rust';

/**
 * Only files with a frontmatter `kind:` are graph nodes. Raw sources must never enter the document
 * list, and a wiki page must contribute no node even while it carries `sources` or `source_hash`.
 */

const fixtureRoot = mkdtempSync(join(tmpdir(), 'atlas-library-graph-'));

mkdirSync(join(fixtureRoot, 'sources'), { recursive: true });
mkdirSync(join(fixtureRoot, 'wiki'), { recursive: true });
mkdirSync(join(fixtureRoot, 'capabilities'), { recursive: true });

// Bytes that are not Markdown and not text. The point is that nothing reads them.
writeFileSync(join(fixtureRoot, 'sources/plan.pdf'), Buffer.from('%PDF-1.7\n%âãÏÓ\n'));
writeFileSync(join(fixtureRoot, 'sources/budget.xlsx'), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
// Markdown under `sources/` is a raw source like the PDF beside it: listed by name and size,
// never parsed as a page, never a node.
writeFileSync(
  join(fixtureRoot, 'sources/plan-notes.md'),
  '---\norigin: sources/plan.pdf\n---\n\n# Plan notes\n',
);
mkdirSync(join(fixtureRoot, 'sources/Planning'), { recursive: true });
writeFileSync(
  join(fixtureRoot, 'sources/Planning/roadmap.md'),
  '---\nkind: domain\ntitle: Roadmap\n---\n\n# Roadmap\n',
);
writeFileSync(
  join(fixtureRoot, 'wiki/quarter-plan.md'),
  [
    '---',
    'created_by: agent:claude',
    'sources: [sources/plan.pdf]',
    'source_hash:',
    '  sources/plan.pdf: abc123',
    'compiled_at: 2026-09-05T10:00:00Z',
    'domains: [ai-agent-partner]',
    '---',
    '',
    '# Quarter plan',
    '',
    'The plan names three deliverables (sources/plan.pdf, p. 2).',
    '',
  ].join('\n'),
);
writeFileSync(
  join(fixtureRoot, 'capabilities/mcp-server.md'),
  '---\nkind: capability\ntitle: MCP server\n---\n\n# MCP server\n',
);

afterAll(() => rmSync(fixtureRoot, { recursive: true, force: true }));

/** Every file of the fixture, read as the app's Rust reads the folder. */
function fixtureFiles(path: string, prefix = ''): Record<string, HeldFile> {
  const files: Record<string, HeldFile> = {};
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    const child = join(path, entry.name);
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(files, fixtureFiles(child, relative));
    else files[relative] = { content: readFileSync(child), mtimeMs: Math.trunc(statSync(child).mtimeMs) };
  }
  return files;
}

const fixtureFolder = () => heldFolderThroughRust(fixtureFiles(fixtureRoot), 'fixture');

describe('the library never enters the graph', () => {
  it('the manifest keeps raw sources out of docs and in their own list', async () => {
    const build = (await fixtureFolder()).mirror;
    const slugs = build.manifest.docs.map((doc) => doc.slug);

    expect(slugs).not.toContain('sources/plan.pdf');
    expect(slugs).not.toContain('sources/budget.xlsx');
    expect(build.manifest.sources?.map((source) => source.path).sort()).toEqual([
      'sources/Planning/roadmap.md',
      'sources/budget.xlsx',
      'sources/plan-notes.md',
      'sources/plan.pdf',
    ]);
    // Markdown under sources/ is a source, not a document: it never reaches `docs`.
    expect(slugs).not.toContain('sources/plan-notes');
  });

  it('the manifest lists a raw source by metadata only', async () => {
    const build = (await fixtureFolder()).mirror;
    const plan = build.manifest.sources?.find((source) => source.path === 'sources/plan.pdf');
    expect(plan).toMatchObject({ name: 'plan.pdf', format: 'pdf' });
    expect(plan!.bytes).toBeGreaterThan(0);
    // There is nowhere for content to be. `VaultSourceFile` has no field for it.
    expect(Object.keys(plan!).sort()).toEqual(['bytes', 'format', 'mtime', 'name', 'path']);
  });

  it('a sources/ file that carries kind: is not a node', async () => {
    const appNodes = (await fixtureFolder()).mirror.ontology
      .nodes.filter((node) => node.sourceSlug)
      .map((node) => node.sourceSlug);

    expect(appNodes).toEqual(['capabilities/mcp-server']);
  });

  it('a wiki page contributes no node, however much frontmatter it carries', async () => {
    const build = (await fixtureFolder()).mirror;
    const derived = build.ontology;

    expect(derived.nodes.some((node) => node.sourceSlug === 'wiki/quarter-plan')).toBe(false);
    expect(derived.nodes.some((node) => node.id.includes('quarter-plan'))).toBe(false);
    // The one document that does carry `kind:` is still drawn, so this proves absence
    // rather than an empty derivation.
    expect(derived.nodes.some((node) => node.id === 'capability:mcp-server')).toBe(true);
  });

  it('Markdown under sources/ contributes no node either', async () => {
    const build = (await fixtureFolder()).mirror;
    const derived = build.ontology;
    expect(derived.nodes.some((node) => node.sourceSlug === 'sources/plan-notes')).toBe(false);
  });
});
