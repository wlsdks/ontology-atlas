import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ invoke: vi.fn(), tauri: true }));

vi.mock('@tauri-apps/api/core', () => ({ invoke: native.invoke, isTauri: () => native.tauri }));

import { signedInAtWork } from './agent-accounts.fixture';
import { agentAccountsLink } from './tauri-agent-accounts-link';

describe('agentAccountsLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    native.tauri = true;
  });

  it('names a tool and hands the answer on', async () => {
    native.invoke.mockResolvedValueOnce(signedInAtWork);
    await expect(agentAccountsLink.whoIsSignedIn('claude')).resolves.toBe(signedInAtWork);
    expect(native.invoke.mock.calls).toEqual([['agent_sign_in', { tool: 'claude' }]]);
  });

  it('answers outside the app that nobody can be asked here', async () => {
    native.tauri = false;
    await expect(agentAccountsLink.whoIsSignedIn('codex')).resolves.toEqual({ is: 'notSupportedHere' });
    expect(native.invoke).not.toHaveBeenCalled();
  });
});
