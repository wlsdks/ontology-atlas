import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  GATED_SESSION_MODE,
  isGuardedRuntime,
} from '@/features/acp-session/model/runtime-wiring/runtime-gate';

import { readAcpRust } from '../../helpers/read-acp-rust';

/**
 * The screen and the session must agree on whether a checkpoint exists. Claude asks via isolated
 * config; Codex needs the forced `read-only` mode plus a server-owned typed checkpoint for Atlas MCP
 * writes.
 */

const ROOT = join(import.meta.dirname, '..', '..', '..');

describe('the gate: what is said and what is applied must match', () => {
  it('forces read-only mode only on the verified Codex adapter', () => {
    expect(GATED_SESSION_MODE).toEqual({ 'codex-acp': 'read-only' });
  });

  it('a runner with settings isolation also counts as "will ask"', () => {
    expect(isGuardedRuntime('claude-acp', true)).toBe(true);
  });

  it('a runner that is neither says it has no gate, never pretending there is one', () => {
    expect(isGuardedRuntime('gemini', false)).toBe(false);
    expect(isGuardedRuntime('cursor', false)).toBe(false);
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
    const question = readFileSync(join(ROOT, 'src-tauri/crates/agent-hosting/src/acp/isolation/current_login.rs'), 'utf8');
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
    const planted = '// isGuardedRuntime(runtime.id, runtime.isolated)\nconst guarded = runtime.isolated;';
    expect(screenGateFindings(planted)).toEqual(['no call', 'rebuilt']);
  });

  it('codex opens only when the verified read-only mode and the server write gate are both present', () => {
    expect(GATED_SESSION_MODE['codex-acp']).toBe('read-only');
    expect(isGuardedRuntime('codex-acp', false)).toBe(true);

    const registry = JSON.parse(
      readFileSync(join(ROOT, 'src-tauri/crates/agent-hosting/src/acp-registry.json'), 'utf8'),
    ) as { agents: Array<{ id: string; launch?: { package?: string } }> };
    // v2.18.0 AgentMode (readOnly as in 2.15.0): on-request, reviewed by the person, no network, sent again with every turn; if requirements hide it, set_mode is refused and the start fails closed.
    // The separate workspace-write mode is excluded by mode-safety.ts; MCP keeps its own gate.
    expect(registry.agents.find((agent) => agent.id === 'codex-acp')?.launch?.package).toBe(
      '@agentclientprotocol/codex-acp@2.18.0',
    );
    expect(readFileSync(join(ROOT, 'src-tauri/crates/mcp-server/src/consent/mod.rs'), 'utf8')).toContain(
      'codex_approval_kind',
    );
  });
});

/**
 * What keeps the Agents board from deciding chat eligibility on its own: comments are stripped, so
 * only a real call to the shared predicate counts, and `isolated` alone may not stand in for it.
 */
function screenGateFindings(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const findings: string[] = [];
  if (!/isGuardedRuntime\(runtime\.id, runtime\.isolated\)/.test(code)) findings.push('no call');
  if (/=\s*runtime\.isolated\s*;|\.filter\(\(\w+\) => \w+\.isolated\)/.test(code)) findings.push('rebuilt');
  return findings;
}
