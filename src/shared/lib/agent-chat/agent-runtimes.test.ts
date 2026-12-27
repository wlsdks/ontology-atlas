import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn(() => false) }));

vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke, isTauri: mocks.isTauri }));

afterEach(() => {
  mocks.invoke.mockReset();
  mocks.isTauri.mockReturnValue(false);
});

describe('runtime login checks are shared between screens', () => {
  async function freshBridge() {
    vi.resetModules();
    mocks.isTauri.mockReturnValue(true);
    return import('./agent-runtimes');
  }
  it('names the program that runs, whatever the registry calls it', async () => {
    const { detectAgentRuntimes } = await freshBridge();
    mocks.invoke.mockResolvedValue([{ id: 'claude-acp', label: 'Claude Agent', state: 'ready' }, { id: 'codex-acp', label: 'Codex', state: 'ready' }]);
    for (const probeLogin of [false, true]) expect((await detectAgentRuntimes({ probeLogin }))?.map(({ label }) => label)).toEqual(['Claude Code', 'Codex']);
  });

  it('takes the sign-in of the person\'s own Claude Code in a terminal, whatever the list says', async () => {
    const { detectAgentRuntimes } = await freshBridge();
    mocks.invoke.mockImplementation(async (command: string) => (command === 'agent_sign_in'
      ? { is: 'program', path: '/home/sam/.local/bin/claude', version: '2.1.358', signIn: { is: 'signedIn', address: null }, before: null, sameAs: null }
      : [{ id: 'claude-acp', label: 'Claude Agent', state: 'login-needed', cliPath: '/home/sam/.local/bin/claude' }]));

    expect((await detectAgentRuntimes())?.map(({ state }) => state)).toEqual(['login-unknown']);
    expect((await detectAgentRuntimes({ probeLogin: true }))?.map(({ state }) => state)).toEqual(['ready']);
  });

  const signedOut = { is: 'program', path: null, version: null, signIn: { is: 'signedOut' }, before: null, sameAs: null };
  const signedIn = { ...signedOut, signIn: { is: 'signedIn', address: null } };
  it.each<[string, string, () => unknown, string]>([
    ['is signed out there, where the list calls it ready', 'ready', () => signedOut, 'login-needed'],
    ['is signed in there, where the list found no Node.js', 'node-missing', () => signedIn, 'ready'],
    ['answered nothing', 'ready', () => null, 'login-unknown'],
  ])('takes the sign-in of Codex in a terminal: it %s', async (_, found, told, state) => {
    const { detectAgentRuntimes } = await freshBridge();
    mocks.invoke.mockImplementation(async (command: string) => (command === 'agent_sign_in' ? told() : [{ id: 'codex-acp', label: 'Codex', state: found, cliPath: '/bin/codex' }]));
    expect((await detectAgentRuntimes({ probeLogin: true }))?.map((runtime) => runtime.state)).toEqual([state]);
  });

  const loginChecks = () =>
    mocks.invoke.mock.calls.filter(([command, args]) => command === 'acp_detect_runtimes' && args?.probeLogin).length;

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends one login check for any number of screens asking at once', async () => {
    mocks.invoke.mockResolvedValue([]);
    const { detectAgentRuntimes } = await freshBridge();

    await Promise.all(Array.from({ length: 5 }, () => detectAgentRuntimes({ probeLogin: true })));

    expect(loginChecks()).toBe(1);
  });

  it('reuses the answer for a minute and then asks again', async () => {
    vi.useFakeTimers();
    mocks.invoke.mockResolvedValue([]);
    const { detectAgentRuntimes } = await freshBridge();

    await detectAgentRuntimes({ probeLogin: true });
    vi.advanceTimersByTime(59_000);
    await detectAgentRuntimes({ probeLogin: true });
    expect(loginChecks()).toBe(1);

    vi.advanceTimersByTime(2_000);
    await detectAgentRuntimes({ probeLogin: true });
    expect(loginChecks()).toBe(2);
  });

  it('asks again at once when a person presses re-check', async () => {
    mocks.invoke.mockResolvedValue([]);
    const { detectAgentRuntimes } = await freshBridge();

    await detectAgentRuntimes({ probeLogin: true });
    await detectAgentRuntimes({ probeLogin: true, force: true });

    expect(loginChecks()).toBe(2);
  });

  it('asks again after an answer that wants a sign-in, while still sharing the one in flight', async () => {
    mocks.invoke.mockResolvedValue([{ id: 'claude-acp', state: 'login-needed' }]);
    const { detectAgentRuntimes } = await freshBridge();

    await Promise.all([detectAgentRuntimes({ probeLogin: true }), detectAgentRuntimes({ probeLogin: true })]);
    expect(loginChecks()).toBe(1);

    await detectAgentRuntimes({ probeLogin: true });
    expect(loginChecks()).toBe(2);
  });

  it('does not keep a failed check for the next screen', async () => {
    mocks.invoke.mockRejectedValueOnce(new Error('bridge busy')).mockResolvedValue([]);
    const { detectAgentRuntimes } = await freshBridge();

    await expect(detectAgentRuntimes({ probeLogin: true })).rejects.toThrow('bridge busy');
    await detectAgentRuntimes({ probeLogin: true });

    expect(loginChecks()).toBe(2);
  });

  it('leaves the disk-only pass unshared, since it launches nothing', async () => {
    mocks.invoke.mockResolvedValue([]);
    const { detectAgentRuntimes } = await freshBridge();

    await Promise.all([detectAgentRuntimes(), detectAgentRuntimes()]);

    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(loginChecks()).toBe(0);
  });
});
