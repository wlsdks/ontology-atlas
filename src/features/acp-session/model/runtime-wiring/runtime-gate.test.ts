import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import type { McpServerLaunch } from '@/shared/config';

import registry from '../../../../../src-tauri/src/acp-registry.json';
import { readAcpRust } from '../../../../../tests/helpers/read-acp-rust';

import { runtimeCarriesConnectors, runtimeOwnsWriteGate } from './runtime-gate';
import { vaultMcpServers } from './vault-mcp-server';

const LAUNCH = {
  kind: 'app-bundled',
  command: '/Applications/Atlas.app/ontology-atlas-mcp',
  args: [],
} as const satisfies McpServerLaunch;
const VAULT = '/Users/someone/vault';

function envOf(servers: ReturnType<typeof vaultMcpServers>) {
  return Object.fromEntries((servers[0]?.env ?? []).map((e) => [e.name, e.value]));
}

/**
 * The rule these tests hold: **one session, one checkpoint, held by whoever can
 * actually hold it.** A runtime whose own isolated configuration produces the
 * permission request keeps the gate; every other runtime — including one nobody has
 * measured yet — gets the server-side gate instead, because the measured failure was
 * an Atlas MCP write reaching disk with no request at all.
 */
describe('who holds the write checkpoint', () => {
  it('hands the gate to a runtime whose own config already asks', () => {
    expect(runtimeOwnsWriteGate('claude-acp')).toBe(true);
  });

  it('keeps the gate on the server for a runtime whose config does not ask', () => {
    expect(runtimeOwnsWriteGate('codex-acp')).toBe(false);
  });

  it('defaults an unmeasured runtime to the server gate, not to trust', () => {
    expect(runtimeOwnsWriteGate('some-new-agent')).toBe(false);
    expect(runtimeOwnsWriteGate(null)).toBe(false);
    expect(runtimeOwnsWriteGate(undefined)).toBe(false);
  });

  it('does not double-prompt the runtime that already asks', () => {
    const env = envOf(vaultMcpServers(LAUNCH, VAULT, null, { ownsWriteGate: true }));
    expect(env.OATLAS_VAULT).toBe(VAULT);
    expect(env.OATLAS_WRITE_CONSENT).toBeUndefined();
  });

  it('turns the server gate on for everyone else', () => {
    const env = envOf(vaultMcpServers(LAUNCH, VAULT, null, { ownsWriteGate: false }));
    expect(env.OATLAS_WRITE_CONSENT).toBe('on');
  });

  it('turns the server gate on when the caller says nothing', () => {
    const env = envOf(vaultMcpServers(LAUNCH, VAULT));
    expect(env.OATLAS_WRITE_CONSENT).toBe('on');
  });

  /**
   * Isolation and gate ownership differ: a runtime may be isolated without owning the gate,
   * but must never own the gate without being isolated.
   */
  it('never claims gate ownership for a runtime the app does not isolate', () => {
    const rust = readAcpRust(process.cwd());
    const block = rust.slice(rust.indexOf('ISOLATION: &[IsolationSpec]'));
    const isolated = [...block.slice(0, block.indexOf('];')).matchAll(/id:\s*"([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(isolated.length, 'the Rust isolation table must not be empty').toBeGreaterThan(0);
    const agents = registry.agents.map((agent) => agent.id);
    expect(agents).toEqual(expect.arrayContaining(isolated));
    expect(agents.filter(runtimeOwnsWriteGate).length, 'no runtime of the registry owns the gate').toBeGreaterThan(0);
    for (const id of [...agents, 'unknown-agent']) {
      if (runtimeOwnsWriteGate(id) || runtimeCarriesConnectors(id)) {
        expect(isolated, `${id} is trusted to ask, but Rust does not isolate it`).toContain(id);
      }
    }
  });
});
