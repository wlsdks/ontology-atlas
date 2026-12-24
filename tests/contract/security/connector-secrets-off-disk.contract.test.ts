import { spawnSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import type { ConnectorRecord } from '@/shared/lib/connectors/connector-record';
import { CONNECTORS_RELATIVE_PATH, createConnectorStore } from '@/shared/lib/connectors/connector-store';

import { connectorsText } from '../../helpers/fake-connectors-vault';

/**
 * A connector's environment is where its API token goes, and `connectors.json` lives inside the
 * person's vault — a folder that syncs, backs up, and gets committed. Two separate things have to
 * agree for a token to stay off disk, and neither can see the other:
 *
 * 1. Rust refuses to write a credential-shaped literal, and the page's store surfaces that refusal;
 * 2. the file's folder is ignored by Git, in this repository and in the person's own vault.
 *
 * Either of them alone is a rule somebody can walk around, so they are pinned together. `git
 * check-ignore` is used rather than a `.gitignore` string match, because what protects the file is
 * Git's own answer and not a line that looks like it should work.
 */

const repoRoot = process.cwd();

function gitIgnores(path: string): boolean {
  const result = spawnSync('git', ['check-ignore', '-q', path], { cwd: repoRoot });
  return result.status === 0;
}

function connector(overrides: Partial<ConnectorRecord> = {}): ConnectorRecord {
  return {
    id: 'c1',
    name: 'notion',
    transport: 'stdio',
    command: '/opt/homebrew/bin/npx',
    args: [],
    env: [],
    headers: [],
    enabled: false,
    ...overrides,
  };
}

describe('a connector secret never reaches the vault folder', () => {
  it('keeps the connectors file inside a folder Git ignores', () => {
    expect(gitIgnores(CONNECTORS_RELATIVE_PATH)).toBe(true);
    expect(gitIgnores('docs/ontology/.ontology-atlas/connectors.json')).toBe(true);
    // The rule is the folder, not this one filename — a later sidecar file inherits it.
    expect(gitIgnores('.ontology-atlas/anything-later.json')).toBe(true);
    // Sanity: the probe can say no, so a green result above means something.
    expect(gitIgnores('README.md')).toBe(false);
  });

  const store = () => {
    const writes: string[] = [];
    return { writes, store: createConnectorStore(connectorsText(() => writes.at(-1) ?? null, (text) => { writes.push(text); })) };
  };

  it('refuses every credential-shaped variable, in env and in headers alike', async () => {
    const { store: file, writes } = store();
    for (const name of ['NOTION_TOKEN', 'GITHUB_API_KEY', 'MY_SECRET', 'DB_PASSWORD', 'Authorization']) {
      for (const list of ['env', 'headers']) {
        const refused = await file.upsert(connector({ [list]: [{ name, value: 'live-value' }] }));
        expect(refused.status, `${name} in ${list}`).toBe('blocked_secret');
        expect(JSON.stringify(refused)).not.toContain('live-value');
      }
    }
    expect(writes).toEqual([]);
  });

  it('lets a keychain reference and a plain value through, because that is the path that must stay open', async () => {
    // A refusal with no alternative is how somebody ends up keeping the whole file elsewhere.
    const { store: file, writes } = store();
    const env = [{ name: 'NOTION_TOKEN', secretRef: 'connector:c1:NOTION_TOKEN' }, { name: 'NOTION_VERSION', value: '2022-06-28' }];
    expect((await file.upsert(connector({ env }))).status).toBe('saved');
    expect(JSON.parse(writes.at(-1)!).connectors[0].env).toEqual(env);
  });
});
