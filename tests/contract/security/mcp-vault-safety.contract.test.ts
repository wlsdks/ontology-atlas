import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';

import { callServerTool } from '../server-session/call-server-tool';

/**
 * The server must read only the folder it was given. A real server is started and called over
 * JSON-RPC, since calling the function directly cannot confirm it is invoked at that point.
 */

const OUTSIDE = '/etc';

/**
 * One tool call, asked of a real server over stdio; `text` is the whole answer as an agent reads it.
 * No repository is named: with one, the boundary would be tested only where the launcher drew it.
 */
async function callTool(vaultRoot: string, name: string, args: Record<string, unknown>, startIn?: string) {
  const { isError, value } = await callServerTool(vaultRoot, name, args, { repoRoot: null, startIn });
  return { isError, text: typeof value === 'string' ? value : JSON.stringify(value) };
}

function makeVault(): string {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-scan-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, 'project.md'),
    '---\nkind: project\ntitle: Probe\nuid: 11111111-1111-4111-8111-111111111111\n---\n',
    'utf8',
  );
  return dir;
}

describe('MCP rename: names differing only in case are the same file', () => {
  /**
   * The upstream collision check is a string comparison, so a case-only rename looked like two names
   * while macOS saw one file; writing then deleting the old name deleted the new file.
   */
  it('a rename that differs only in case is **refused** and the file stays as it is', async () => {
    const vault = mkdtempSync(join(tmpdir(), 'atlas-case-'));
    onTestFinished(() => rmSync(vault, { recursive: true, force: true }));
    mkdirSync(join(vault, 'capabilities'), { recursive: true });
    writeFileSync(
      join(vault, 'capabilities', 'Auth.md'),
      '---\nkind: capability\ntitle: Auth\nuid: 22222222-2222-4222-8222-222222222222\n---\n\nbody\n',
      'utf8',
    );

    const result = await callTool(vault, 'rename_concept', {
      oldSlug: 'capabilities/Auth',
      newSlug: 'capabilities/auth',
      confirm: true,
      overwrite: true,
    });

    expect(result.isError, `was not refused: ${result.text.slice(0, 200)}`).toBe(true);
    expect(result.text).toMatch(/letter case/);
    // And above all — **the file must still be there.**
    expect(
      readdirSync(join(vault, 'capabilities')),
      'the document is gone, which is exactly what this check is meant to prevent',
    ).toContain('Auth.md');
  });
});

describe('MCP scan boundary: reads only the folder it was opened on', () => {
  it('a path outside the vault is refused (asks a real server over JSON-RPC)', async () => {
    const vault = makeVault();
    const result = await callTool(vault, 'analyze_repo_structure', { rootPath: OUTSIDE });
    expect(result.isError, `scanning «${OUTSIDE}» got through: ${result.text.slice(0, 200)}`).toBe(
      true,
    );
    // Why it was blocked must be human-readable — the agent decides what to do next from it.
    expect(result.text).toMatch(/inside the vault/);
  });

  it('inside the vault passes as it is, since blocking is not the goal', async () => {
    const vault = makeVault();
    const result = await callTool(vault, 'analyze_repo_structure', { rootPath: vault });
    expect(result.isError, `scanning its own vault was blocked: ${result.text.slice(0, 200)}`).toBe(false);
  });

  it('the validation tool that takes `repoRoot` sees the same boundary', async () => {
    const vault = makeVault();
    const result = await callTool(vault, 'validate_vault', { repoRoot: OUTSIDE });
    expect(result.isError, `validate_vault looked at «${OUTSIDE}»`).toBe(true);
    // A server that crashed is an error too; only the boundary says this.
    expect(result.text).toMatch(/repoRoot must be inside the vault/);
  });

  it('started in the vault folder, it refuses a checkout elsewhere on the disk', async () => {
    const vault = makeVault();
    for (const [tool, argument] of [['analyze_repo_structure', 'rootPath'], ['validate_vault', 'repoRoot']] as const) {
      const result = await callTool(vault, tool, { [argument]: process.cwd() }, vault);
      expect(result.isError, `${tool} read this checkout: ${result.text.slice(0, 200)}`).toBe(true);
      expect(result.text).toContain(`${argument} must be inside the vault`);
    }
  });
});
