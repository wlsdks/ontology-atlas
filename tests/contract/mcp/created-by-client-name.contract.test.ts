import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';

import { callServerTool } from '../server-session/call-server-tool';

/**
 * `created_by` names the connecting client: the heartbeat in `.ontology-atlas/agent-activity.json`,
 * else the `clientInfo.name` sent at connect. The proof is the real server over stdio.
 */
const addConcept = (vault: string, args: Record<string, unknown>) =>
  callServerTool(vault, 'add_concept', args, { clientName: 'claude-code' });

function makeVault(): string {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-created-by-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, 'project.md'),
    '---\nuid: 11111111-1111-4111-8111-111111111111\nslug: project\nkind: project\ntitle: Probe\ncontains: [domains/works]\n---\n\nProbe project.\n',
    'utf8',
  );
  mkdirSync(join(dir, 'domains'), { recursive: true });
  writeFileSync(
    join(dir, 'domains', 'works.md'),
    '---\nuid: 22222222-2222-4222-8222-222222222222\nslug: domains/works\nkind: domain\ntitle: Works\ncapabilities: []\nelements: []\n---\n\nPhysical works.\n',
    'utf8',
  );
  return dir;
}

describe('created_by names the connecting client', () => {
  it('stamps agent:<clientInfo.name> on a node written with no heartbeat registered', async () => {
    const vault = makeVault();
    const result = await addConcept(vault, {
      slug: 'elements/timber-sash-frames',
      kind: 'element',
      title: 'Timber sash frames',
      domain: 'domains/works',
      body: '## Definition\nThe nine timber sashes on the south elevation.\n',
    });
    expect(result.isError, JSON.stringify(result.value)).toBe(false);
    const path = join(vault, 'elements', 'timber-sash-frames.md');
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, 'utf8')).toMatch(/created_by:\s*"?agent:claude-code"?/);
  });

  it('lets a registered heartbeat outrank the greeting, as the activity log does', async () => {
    const vault = makeVault();
    mkdirSync(join(vault, '.ontology-atlas'), { recursive: true });
    writeFileSync(
      join(vault, '.ontology-atlas', 'agent-activity.json'),
      JSON.stringify({ agent: 'codex', state: 'editing', updatedAt: new Date().toISOString() }),
      'utf8',
    );
    const result = await addConcept(vault, {
      slug: 'elements/platform-lift',
      kind: 'element',
      title: 'Platform lift',
      domain: 'domains/works',
      body: '## Definition\nThe lift at the entrance steps.\n',
    });
    expect(result.isError, JSON.stringify(result.value)).toBe(false);
    expect(readFileSync(join(vault, 'elements', 'platform-lift.md'), 'utf8')).toMatch(/created_by:\s*"?agent:codex"?/);
  });
});
