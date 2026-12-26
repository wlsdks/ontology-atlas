import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn(() => false) }));

vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke, isTauri: mocks.isTauri }));

const at = vi.hoisted(() => ({ isInTerminal: false, isCodexInTerminal: false }));
vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ get IS_CLAUDE_IN_TERMINAL() { return at.isInTerminal; } }));
vi.mock('@/shared/config/agent/codex-in-terminal', () => ({ get IS_CODEX_IN_TERMINAL() { return at.isCodexInTerminal; } }));

afterEach(() => {
  mocks.invoke.mockReset();
  mocks.isTauri.mockReturnValue(false);
  at.isInTerminal = false;
  at.isCodexInTerminal = false;
});

describe('runtime login checks are shared between screens', () => {
  async function freshBridge() {
    vi.resetModules();
    mocks.isTauri.mockReturnValue(true);
    return import('./tauri-acp');
  }
  it.each([[false, 'Claude Agent'], [true, 'Claude Code']])('names what runs, in a terminal: %s', async (isInTerminal, name) => {
    at.isInTerminal = isInTerminal;
    const { detectAcpRuntimes } = await freshBridge();
    mocks.invoke.mockResolvedValue([{ id: 'claude-acp', label: 'Claude Agent', state: 'ready' }, { id: 'codex-acp', label: 'Codex', state: 'ready' }]);
    for (const probeLogin of [false, true]) expect((await detectAcpRuntimes({ probeLogin }))?.map(({ label }) => label)).toEqual([name, 'Codex']);
  });

  it('takes the sign-in of the person\'s own Claude Code in a terminal, whatever the adapter\'s says', async () => {
    at.isInTerminal = true;
    const { detectAcpRuntimes } = await freshBridge();
    mocks.invoke.mockImplementation(async (command: string) => (command === 'agent_sign_in'
      ? { is: 'program', path: '/home/sam/.local/bin/claude', version: '2.1.358', signIn: { is: 'signedIn', address: null }, before: null, sameAs: null }
      : [{ id: 'claude-acp', label: 'Claude Agent', state: 'login-needed', cliPath: '/home/sam/.local/bin/claude' }]));

    expect((await detectAcpRuntimes())?.map(({ state }) => state)).toEqual(['login-unknown']);
    expect((await detectAcpRuntimes({ probeLogin: true }))?.map(({ state }) => state)).toEqual(['ready']);
  });

  const signedOut = { is: 'program', path: null, version: null, signIn: { is: 'signedOut' }, before: null, sameAs: null };
  const signedIn = { ...signedOut, signIn: { is: 'signedIn', address: null } };
  it.each<[string, boolean, string, () => unknown, string]>([
    ['signed out over the adapter that calls it ready', false, 'ready', () => signedOut, 'login-needed'],
    ['signed out over the adapter that could not tell', false, 'login-unknown', () => signedOut, 'login-needed'],
    ['the adapter that found no Node.js, which no sign-in brings', false, 'node-missing', () => signedOut, 'node-missing'],
    ['the adapter where the shell did not answer', false, 'ready', () => ({ is: 'noShell' }), 'ready'],
    ['the adapter where the question failed', false, 'ready', () => { throw new Error('no answer'); }, 'ready'],
    ['the adapter that is signed out itself', false, 'login-needed', () => signedIn, 'login-needed'],
    ['the terminal alone, where Codex runs in it', true, 'node-missing', () => signedIn, 'ready'],
  ])('takes for Codex %s', async (_, isInTerminal, found, told, state) => {
    at.isCodexInTerminal = isInTerminal;
    const { detectAcpRuntimes } = await freshBridge();
    mocks.invoke.mockImplementation(async (command: string) => (command === 'agent_sign_in' ? told() : [{ id: 'codex-acp', label: 'Codex', state: found, cliPath: '/bin/codex' }]));
    expect((await detectAcpRuntimes({ probeLogin: true }))?.map((runtime) => runtime.state)).toEqual([state]);
  });

  const loginChecks = () =>
    mocks.invoke.mock.calls.filter(([command, args]) => command === 'acp_detect_runtimes' && args?.probeLogin).length;

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends one login check for any number of screens asking at once', async () => {
    mocks.invoke.mockResolvedValue([]);
    const { detectAcpRuntimes } = await freshBridge();

    await Promise.all(Array.from({ length: 5 }, () => detectAcpRuntimes({ probeLogin: true })));

    expect(loginChecks()).toBe(1);
  });

  it('reuses the answer for a minute and then asks again', async () => {
    vi.useFakeTimers();
    mocks.invoke.mockResolvedValue([]);
    const { detectAcpRuntimes } = await freshBridge();

    await detectAcpRuntimes({ probeLogin: true });
    vi.advanceTimersByTime(59_000);
    await detectAcpRuntimes({ probeLogin: true });
    expect(loginChecks()).toBe(1);

    vi.advanceTimersByTime(2_000);
    await detectAcpRuntimes({ probeLogin: true });
    expect(loginChecks()).toBe(2);
  });

  it('asks again at once when a person presses re-check', async () => {
    mocks.invoke.mockResolvedValue([]);
    const { detectAcpRuntimes } = await freshBridge();

    await detectAcpRuntimes({ probeLogin: true });
    await detectAcpRuntimes({ probeLogin: true, force: true });

    expect(loginChecks()).toBe(2);
  });

  it('asks again after an answer that wants a sign-in, while still sharing the one in flight', async () => {
    mocks.invoke.mockResolvedValue([{ id: 'claude-acp', state: 'login-needed' }]);
    const { detectAcpRuntimes } = await freshBridge();

    await Promise.all([detectAcpRuntimes({ probeLogin: true }), detectAcpRuntimes({ probeLogin: true })]);
    expect(loginChecks()).toBe(1);

    await detectAcpRuntimes({ probeLogin: true });
    expect(loginChecks()).toBe(2);
  });

  it('does not keep a failed check for the next screen', async () => {
    mocks.invoke.mockRejectedValueOnce(new Error('bridge busy')).mockResolvedValue([]);
    const { detectAcpRuntimes } = await freshBridge();

    await expect(detectAcpRuntimes({ probeLogin: true })).rejects.toThrow('bridge busy');
    await detectAcpRuntimes({ probeLogin: true });

    expect(loginChecks()).toBe(2);
  });

  it('leaves the disk-only pass unshared, since it launches nothing', async () => {
    mocks.invoke.mockResolvedValue([]);
    const { detectAcpRuntimes } = await freshBridge();

    await Promise.all([detectAcpRuntimes(), detectAcpRuntimes()]);

    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(loginChecks()).toBe(0);
  });
});
