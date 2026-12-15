/**
 * Keeps the summary-freshness bridge wired. It is not a degraded surface: nothing is offered or
 * withdrawn, and the same signal reaches web users through `validate_vault.summaryFreshness`.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

function read(relative: string): string {
  return readFileSync(join(process.cwd(), relative), 'utf8');
}

describe('summary freshness bridge', () => {
  it('registers that command, without which the app calls into nothing', () => {
    const lib = read('src-tauri/src/lib.rs');
    expect(lib, 'vault_node_revisions is not in the invoke handler').toContain(
      'git::history::vault_node_revisions',
    );
    expect(lib).toContain('git::history::vault_node_revision_content');
  });

  it('keeps the client calling the command by the name Rust exports', () => {
    const bridge = read('src/shared/lib/git/tauri-git.ts');
    expect(bridge, 'the invoke name drifted from the Rust command name').toContain(
      "'vault_node_revisions'",
    );
    expect(bridge).toContain("'vault_node_revision_content'");
  });

});
