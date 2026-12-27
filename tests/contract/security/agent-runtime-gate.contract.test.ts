import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { hasTalk } from '@/features/acp-session/model/runtime-wiring/runtime-gate';

/** A chat opens only with a program that Atlas runs in a terminal and hears; every screen asks the same function. */

const ROOT = join(import.meta.dirname, '..', '..', '..');

describe('the gate: what is said and what is applied must match', () => {
  it('opens a chat with Claude Code and Codex, and with no other program', () => {
    expect(['claude-acp', 'codex-acp', 'gemini', 'cursor', 'constructor'].filter(hasTalk)).toEqual(['claude-acp', 'codex-acp']);
  });

  it('the screen decides **with that function**, never rebuilding its own criterion', () => {
    const src = readFileSync(join(ROOT, 'src/views/agents/model/agent-paths.ts'), 'utf8');
    expect(screenGateFindings(src)).toEqual([]);
  });

  it('the screen check fails a list of its own, even with the name left in a comment', () => {
    const planted = '// hasTalk(runtime.id)\nconst opens = CHATS.includes(runtime.id);';
    expect(screenGateFindings(planted)).toEqual(['no call']);
  });
});

/**
 * What keeps the Agents board from deciding chat eligibility on its own: comments are stripped, so
 * only a real call to the shared predicate counts.
 */
function screenGateFindings(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const findings: string[] = [];
  if (!/hasTalk\(runtime\.id\)/.test(code)) findings.push('no call');
  return findings;
}
