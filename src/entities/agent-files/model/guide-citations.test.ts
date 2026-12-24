import { describe, expect, it } from 'vitest';

import { AGENT_FILE_RULES, type AgentTool } from './agent-files';

import { guideCitation } from './guide-citations';

/** Tools the classifier resolves but no fetched source covers. */
const UNCITED_TOOLS: readonly AgentTool[] = ['antigravity'];

/** Claude Code reads these only in some repositories, which `harness-setup` works out from the files. */
const READ_IN_SOME_REPOSITORIES: ReadonlySet<string> = new Set(['agents-md:claude-code', 'nested-agents-md:claude-code']);

/** Every (rule, tool) pair the classifier produces is cited or declared uncited. */
describe('every tool×file claim is either cited or declared uncited', () => {
  it('covers every pair the classifier resolves', () => {
    const uncovered: string[] = [];
    for (const rule of AGENT_FILE_RULES) {
      for (const tool of rule.tools) {
        if (UNCITED_TOOLS.includes(tool)) continue;
        if (guideCitation(rule.id, tool)) continue;
        uncovered.push(`${rule.id}:${tool}`);
      }
    }
    expect(uncovered).toEqual([]);
  });

  it('cites nothing the classifier does not actually claim', () => {
    // A citation for a pair no rule produces would read as coverage for a row that never renders.
    const tools = new Set(AGENT_FILE_RULES.flatMap((rule) => rule.tools));
    const stale = AGENT_FILE_RULES.flatMap((rule) =>
      [...tools].filter((tool) => !rule.tools.includes(tool) && guideCitation(rule.id, tool)).map((tool) => `${rule.id}:${tool}`),
    ).filter((pair) => !READ_IN_SOME_REPOSITORIES.has(pair));
    expect(stale).toEqual([]);
  });

  it('every source is an absolute URL a reader can open', () => {
    for (const rule of AGENT_FILE_RULES) {
      for (const tool of rule.tools) {
        const citation = guideCitation(rule.id, tool);
        if (!citation) continue;
        expect(citation.source).toMatch(/^https:\/\/[^\s]+$/);
      }
    }
  });
});

describe('guide citations', () => {
  it('carries the document behind each claim the repository cannot verify itself', () => {
    expect(guideCitation('agents-md', 'codex')?.source).toMatch(/developers\.openai\.com/);
    expect(guideCitation('claude-md', 'claude-code')?.source).toMatch(/^https:\/\//);
    expect(guideCitation('agents-md', 'claude-code')?.source).toMatch(/code\.claude\.com/);
  });

  it('states a condition the repository cannot see rather than a flat "reads it"', () => {
    expect(guideCitation('agents-md', 'copilot')?.condition).toBe('coding-agent');
    expect(guideCitation('agents-md', 'gemini-cli')?.condition).toBe('settings-context');
  });

  it('returns null for a claim with no source, so the screen can say so', () => {
    expect(guideCitation('agents-md', 'antigravity')).toBeNull();
  });
});
