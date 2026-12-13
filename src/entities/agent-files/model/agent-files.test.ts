import { describe, expect, it } from 'vitest';
import {
  analyzeAgentFiles,
  buildAgentFilesUiModel,
  manifestIncludesRepoRoot,
  selectAgentFileDocs,
  WEB_SCAN_ANALYZE_OPTIONS,
} from './agent-files';

// The classifier is checked against the CLI in `tests/contract/harness/agent-files.contract.test.ts`; this
// covers the web adapter: repo-root gate, entry selection and the UI join.

describe('manifestIncludesRepoRoot — honest repo-root gate', () => {
  it('is true when CLAUDE.md or AGENTS.md sits at the manifest root', () => {
    expect(manifestIncludesRepoRoot([{ path: 'CLAUDE.md' }])).toBe(true);
    expect(manifestIncludesRepoRoot([{ path: 'AGENTS.md' }, { path: 'docs/a.md' }])).toBe(true);
  });

  it('is false for a vault picked below the repo root (docs/ontology …)', () => {
    expect(manifestIncludesRepoRoot([])).toBe(false);
    expect(
      manifestIncludesRepoRoot([
        { path: 'README.md' },
        { path: 'capabilities/mcp-server.md' },
        // Nested copies do not make the vault the repo root.
        { path: 'sub/CLAUDE.md' },
      ]),
    ).toBe(false);
  });
});

describe('selectAgentFileDocs', () => {
  it('keeps only classified agent files from the manifest', () => {
    const docs = [
      { path: 'CLAUDE.md', slug: 'CLAUDE' },
      { path: 'AGENTS.md', slug: 'AGENTS' },
      { path: 'GEMINI.md', slug: 'GEMINI' },
      { path: 'README.md', slug: 'README' },
      { path: 'docs/FEATURES.md', slug: 'docs/FEATURES' },
    ];
    expect(selectAgentFileDocs(docs).map((d) => d.path)).toEqual([
      'CLAUDE.md',
      'AGENTS.md',
      'GEMINI.md',
    ]);
  });
});

describe('buildAgentFilesUiModel', () => {
  it('joins analysis records to manifest slugs and counts drift', () => {
    const docs = [
      { path: 'CLAUDE.md', slug: 'CLAUDE' },
      { path: 'AGENTS.md', slug: 'AGENTS' },
    ];
    const analysis = analyzeAgentFiles({
      files: [
        { path: 'CLAUDE.md', content: 'no import\n' },
        { path: 'AGENTS.md', content: '# guide\n' },
      ],
      existingPaths: docs.map((d) => d.path),
      unverifiablePrefixes: [...WEB_SCAN_ANALYZE_OPTIONS.unverifiablePrefixes],
      verifiableExtensions: [...WEB_SCAN_ANALYZE_OPTIONS.verifiableExtensions],
    });
    const model = buildAgentFilesUiModel(analysis, docs);
    expect(model.records.map((r) => r.slug)).toEqual(['AGENTS', 'CLAUDE']);
    const claude = model.records.find((r) => r.slug === 'CLAUDE');
    expect(claude?.drift).toEqual(['missing-agents-import']);
    expect(claude?.tools).toEqual(['claude-code']);
    expect(model.driftCount).toBe(1);
  });

  it('marks dot-path refs unverified in web mode instead of false-missing', () => {
    const docs = [{ path: 'AGENTS.md', slug: 'AGENTS' }];
    const analysis = analyzeAgentFiles({
      files: [{ path: 'AGENTS.md', content: '@.claude/rules/design.md\n' }],
      existingPaths: docs.map((d) => d.path),
      unverifiablePrefixes: [...WEB_SCAN_ANALYZE_OPTIONS.unverifiablePrefixes],
      verifiableExtensions: [...WEB_SCAN_ANALYZE_OPTIONS.verifiableExtensions],
    });
    expect(analysis.checks.atRefs.unverifiedRefs).toBe(1);
    expect(analysis.checks.atRefs.missingRefs).toBe(0);
    expect(buildAgentFilesUiModel(analysis, docs).driftCount).toBe(0);
  });
});

describe('analyzeAgentFiles — copies that spell one link from two folders', () => {
  const pair = (claudeLine: string, agentsLine: string) =>
    analyzeAgentFiles({ files: [
      { path: '.claude/skills/ship/SKILL.md', content: `# Ship\n\n${claudeLine}\n` },
      { path: '.agents/skills/ship/SKILL.md', content: `# Ship\n\n${agentsLine}\n` },
    ] }).drift.map((finding) => finding.code);

  it('reads them as the same guidance when both links reach one file', () => {
    expect(pair(
      'Follow the [workflow](../../../.agents/skills/ship/workflow.md) first.',
      'Follow the [workflow](workflow.md) first.',
    )).not.toContain('skill-copy-diverged');
  });

  it('still reports a link to another file, and other words around the same link', () => {
    expect(pair('Follow the [workflow](workflow.md).', 'Follow the [workflow](workflow.md).')).not.toContain('skill-copy-diverged');
    expect(pair('Read [a](../../../.agents/skills/ship/a.md).', 'Read [a](b.md).')).toContain('skill-copy-diverged');
    expect(pair('Read [a](../../../.agents/skills/ship/a.md) now.', 'Read [a](a.md) later.')).toContain('skill-copy-diverged');
  });
});
