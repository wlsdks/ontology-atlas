import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { hasTalk } from '@/features/acp-session/model/runtime-wiring/runtime-gate';

import { readAcpRust } from '../../helpers/read-acp-rust';

/** A chat opens only with a program that Atlas runs in a terminal and hears; every screen asks the same function. */

const ROOT = join(import.meta.dirname, '..', '..', '..');

describe('the gate: what is said and what is applied must match', () => {
  it('opens a chat with Claude Code and Codex, and with no other program', () => {
    expect(['claude-acp', 'codex-acp', 'gemini', 'cursor', 'constructor'].filter(hasTalk)).toEqual(['claude-acp', 'codex-acp']);
  });

  it('a runner that promised settings isolation does not start a process after a preparation failure', () => {
    const src = readFileSync(join(ROOT, 'src-tauri/crates/agent-hosting/src/acp/session/start.rs'), 'utf8');
    expect(src).toMatch(/prepare_runtime_isolation\([\s\S]*?\)\?/);
    expect(src, 'a branch remains that swallows the isolation failure and starts a non-isolated process').not.toContain(
      'isolation_failure',
    );
  });

  it('session start and the login check use the same parent-environment blocking function', () => {
    const lib = readFileSync(join(ROOT, 'src-tauri/crates/agent-hosting/src/acp/session/start.rs'), 'utf8');
    const acp = readAcpRust(ROOT);
    const start = lib.slice(lib.indexOf('fn command('), lib.indexOf('fn first_run('));
    // The question is built in one function and run by another, which starts the command as it was built.
    const question = readFileSync(join(ROOT, 'src-tauri/crates/agent-setup/src/isolation/current_login.rs'), 'utf8');
    const probe = question.slice(question.indexOf('fn question_about('));
    const runner = acp.slice(acp.indexOf('fn run_to_its_end('));
    expect(probe, 'could not find where the login check builds its command').toContain('["auth", "status"]');
    expect(runner, 'could not find where the login check starts the process').toContain('command.spawn()');
    expect(runner.slice(0, runner.indexOf('command.spawn()')), 'the run changes the environment the question was given').not.toMatch(/\.envs?\(|env_clear/);

    expect(start, 'if only the real session inherits the parent environment as is, the login verdict and the run diverge').toContain(
      'apply_runtime_environment',
    );
    expect(probe, 'if only the login check inherits the parent environment as is, the ready verdict diverges from the real session').toContain(
      'apply_runtime_environment',
    );
  });

  it('the screen decides **with that function**, never rebuilding its own criterion', () => {
    const src = readFileSync(join(ROOT, 'src/views/agents/model/agent-paths.ts'), 'utf8');
    expect(screenGateFindings(src)).toEqual([]);
  });

  it('the screen check fails a criterion rebuilt from `isolated`, even with the name left in a comment', () => {
    const planted = '// hasTalk(runtime.id)\nconst guarded = runtime.isolated;';
    expect(screenGateFindings(planted)).toEqual(['no call', 'rebuilt']);
  });
});

/**
 * What keeps the Agents board from deciding chat eligibility on its own: comments are stripped, so
 * only a real call to the shared predicate counts, and `isolated` alone may not stand in for it.
 */
function screenGateFindings(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const findings: string[] = [];
  if (!/hasTalk\(runtime\.id\)/.test(code)) findings.push('no call');
  if (/=\s*runtime\.isolated\s*;|\.filter\(\(\w+\) => \w+\.isolated\)/.test(code)) findings.push('rebuilt');
  return findings;
}
