import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { acpSessionPid } from './acp-session-pid';

describe('acpSessionPid', () => {
  it('reads the pid from the id acp_start mints, and from no other id', () => {
    const minted = readFileSync(join(process.cwd(), 'src-tauri/crates/agent-hosting/src/acp/session/start.rs'), 'utf8');
    expect(minted).toContain('format!("acp-{seq}-{}", key.pid())');
    expect(acpSessionPid('acp-12-4242')).toBe(4242);
    for (const id of ['acp-12-', 'acp--4242', 'acp-12-42x', 'session-4242']) expect(acpSessionPid(id)).toBeNull();
  });
});
