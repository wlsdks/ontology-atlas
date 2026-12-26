import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  isTauri: vi.fn(() => false),
  Channel: class<T> {
    readonly onmessage: (message: T) => void;
    constructor(onmessage: (message: T) => void) {
      this.onmessage = onmessage;
    }
  },
}));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: mocks.invoke,
  isTauri: mocks.isTauri,
  Channel: mocks.Channel,
}));

const events = vi.hoisted(() => ({
  handler: null as ((event: { payload: unknown }) => void) | null,
  unlistened: 0,
}));

vi.mock('@tauri-apps/api/event', () => ({
  listen: async (_name: string, handler: (event: { payload: unknown }) => void) => {
    events.handler = handler;
    return () => {
      events.unlistened += 1;
      events.handler = null;
    };
  },
}));

const at = vi.hoisted(() => ({ isInTerminal: false }));
vi.mock('@/shared/config/agent/claude-in-terminal', () => ({ get IS_CLAUDE_IN_TERMINAL() { return at.isInTerminal; } }));

import { listenToAcpSession, prepareAcpAdapter, sendAcpLine, startAcpSession, stopAcpSession } from './tauri-acp';

type SessionChannel = { onmessage: (event: unknown) => void };

afterEach(() => {
  mocks.invoke.mockReset();
  mocks.isTauri.mockReturnValue(false);
  at.isInTerminal = false;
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

describe('each agent session streams on its own channel', () => {
  function startWith(sessionId: string, beforeAnswer?: (channel: SessionChannel) => void) {
    let channel: SessionChannel | null = null;
    mocks.isTauri.mockReturnValue(true);
    mocks.invoke.mockImplementationOnce(async (_command: string, args: { onEvent: SessionChannel }) => {
      channel = args.onEvent;
      beforeAnswer?.(channel);
      return sessionId;
    });
    return { started: startAcpSession('claude-acp', '/vault'), channel: () => channel! };
  }

  it('hands a listener the events that arrived before it listened, then the rest in order', async () => {
    const session = startWith('acp-1-10', (channel) => {
      channel.onmessage({ kind: 'notice', message: 'npx-first-run-download' });
      channel.onmessage({ kind: 'stderr', line: 'npm warn' });
    });
    expect(await session.started).toBe('acp-1-10');
    const seen: string[] = [];

    await listenToAcpSession('acp-1-10', {
      onNotice: (message) => seen.push(`notice ${message}`),
      onStderr: (line) => seen.push(`stderr ${line}`),
      onMessage: (line) => seen.push(`message ${line}`),
      onExit: (code) => seen.push(`exit ${code}`),
    });
    session.channel().onmessage({ kind: 'message', line: '{"id":1}' });
    session.channel().onmessage({ kind: 'exit', code: 0 });

    expect(seen).toEqual(['notice npx-first-run-download', 'stderr npm warn', 'message {"id":1}', 'exit 0']);
  });

  it('says whether the program is to ask before every write, and that it is not when nobody said', async () => {
    const asked: unknown[] = [];
    mocks.isTauri.mockReturnValue(true);
    mocks.invoke.mockImplementation(async (_command: string, args: { asksEveryWrite: unknown }) => {
      asked.push(args.asksEveryWrite);
      return `acp-every-write-${asked.length}`;
    });
    await startAcpSession('codex-acp', '/vault', { asksEveryWrite: true });
    await startAcpSession('codex-acp', '/vault');
    expect(asked).toEqual([true, false]);
  });

  it('says whether the session gets a vault server that asks, and that it does not when nobody said', async () => {
    const asked: unknown[] = [];
    mocks.isTauri.mockReturnValue(true);
    mocks.invoke.mockImplementation(async (_command: string, args: { vaultServerAsks: unknown }) => {
      asked.push(args.vaultServerAsks);
      return `acp-asks-${asked.length}`;
    });
    await startAcpSession('codex-acp', '/vault', { vaultServerAsks: true });
    await startAcpSession('codex-acp', '/vault');
    expect(asked).toEqual([true, false]);
  });

  it('says whether its chat may have the hand, and that it may not when nobody said', async () => {
    const asked: unknown[] = [];
    mocks.isTauri.mockReturnValue(true);
    mocks.invoke.mockImplementation(async (_command: string, args: { mayHaveHand: unknown }) => {
      asked.push(args.mayHaveHand);
      return `acp-hand-${asked.length}`;
    });
    await startAcpSession('claude-acp', '/vault', { mayHaveHand: true });
    await startAcpSession('claude-acp', '/vault');
    expect(asked).toEqual([true, false]);
  });

  it('never gives one conversation the lines of another', async () => {
    const first = startWith('acp-1-11');
    await first.started;
    const second = startWith('acp-2-12');
    await second.started;
    const heard: string[] = [];
    await listenToAcpSession('acp-1-11', { onMessage: (line) => heard.push(line) });

    second.channel().onmessage({ kind: 'message', line: 'for the second session' });
    first.channel().onmessage({ kind: 'message', line: 'for the first session' });

    expect(heard).toEqual(['for the first session']);
  });

  it('stops delivering once the listener detaches', async () => {
    const session = startWith('acp-1-13');
    await session.started;
    const heard: string[] = [];
    const detach = await listenToAcpSession('acp-1-13', { onMessage: (line) => heard.push(line) });

    detach();
    session.channel().onmessage({ kind: 'message', line: 'after detach' });

    expect(heard).toEqual([]);
  });

  it('stops a session whose startup event count exceeds the retention budget', async () => {
    const session = startWith('acp-count-overflow', (channel) => {
      for (let i = 0; i < 257; i++) channel.onmessage({ kind: 'notice', message: 'progress' });
    });

    await expect(session.started).rejects.toThrow('acp-startup-buffer-overflow');
    expect(mocks.invoke).toHaveBeenCalledWith('acp_stop', { sessionId: 'acp-count-overflow' });
  });

  it('stops startup when one event exceeds the text retention budget', async () => {
    const session = startWith('acp-text-overflow', (channel) => {
      channel.onmessage({ kind: 'message', line: 'x'.repeat(1_048_577) });
    });

    await expect(session.started).rejects.toThrow('acp-startup-buffer-overflow');
    expect(mocks.invoke).toHaveBeenCalledWith('acp_stop', { sessionId: 'acp-text-overflow' });
  });

  it('counts text across separate startup events', async () => {
    const session = startWith('acp-text-sum', (channel) => {
      channel.onmessage({ kind: 'message', line: 'x'.repeat(524_289) });
      channel.onmessage({ kind: 'stderr', line: 'y'.repeat(524_289) });
    });

    await expect(session.started).rejects.toThrow('acp-startup-buffer-overflow');
    expect(mocks.invoke).toHaveBeenCalledWith('acp_stop', { sessionId: 'acp-text-sum' });
  });

  it('replays every startup event up to the count retention budget', async () => {
    const lines = Array.from({ length: 256 }, (_, index) => String(index));
    const session = startWith('acp-count-boundary', (channel) => {
      for (const line of lines) channel.onmessage({ kind: 'message', line });
    });
    await session.started;
    const heard: string[] = [];

    await listenToAcpSession('acp-count-boundary', { onMessage: (line) => heard.push(line) });

    expect(heard).toEqual(lines);
  });

  it('delivers a complete event exactly at the text retention budget', async () => {
    const line = 'x'.repeat(1_048_576);
    const session = startWith('acp-text-boundary', (channel) => {
      channel.onmessage({ kind: 'message', line });
    });
    await session.started;
    const heard = vi.fn();

    await listenToAcpSession('acp-text-boundary', { onMessage: heard });

    expect(heard).toHaveBeenCalledExactlyOnceWith(line);
  });

  it('refuses an overflow after start resolves without replaying a partial protocol prefix', async () => {
    const session = startWith('acp-late-overflow');
    await session.started;
    session.channel().onmessage({ kind: 'message', line: '{"method":"session/request_permission"}' });
    for (let i = 0; i < 256; i++) session.channel().onmessage({ kind: 'stderr', line: 'diagnostic' });
    const heard = vi.fn();

    await expect(listenToAcpSession('acp-late-overflow', { onMessage: heard })).rejects.toThrow('acp-startup-buffer-overflow');

    expect(heard).not.toHaveBeenCalled();
    expect(mocks.invoke).toHaveBeenCalledWith('acp_stop', { sessionId: 'acp-late-overflow' });
  });

  it('ignores channel callbacks after an explicit stop', async () => {
    const session = startWith('acp-explicit-stop');
    await session.started;
    const heard = vi.fn();
    await listenToAcpSession('acp-explicit-stop', { onMessage: heard });

    await stopAcpSession('acp-explicit-stop');
    session.channel().onmessage({ kind: 'message', line: 'late output' });

    expect(heard).not.toHaveBeenCalled();
  });

  it('does not replay the remaining startup events after a listener stops the session', async () => {
    const session = startWith('acp-stop-in-replay', (channel) => {
      channel.onmessage({ kind: 'message', line: 'first' });
      channel.onmessage({ kind: 'message', line: 'after stop' });
    });
    await session.started;
    const heard: string[] = [];

    await listenToAcpSession('acp-stop-in-replay', { onMessage: (line) => {
      heard.push(line);
      void stopAcpSession('acp-stop-in-replay');
    } });

    expect(heard).toEqual(['first']);
  });

  it('refuses partial startup even when native termination rejects', async () => {
    const session = startWith('acp-stop-error');
    await session.started;
    for (let i = 0; i < 257; i++) session.channel().onmessage({ kind: 'notice', message: 'progress' });
    mocks.invoke.mockRejectedValueOnce(new Error('termination-failed'));

    await expect(listenToAcpSession('acp-stop-error', {})).rejects.toThrow('acp-startup-buffer-overflow');
  });
});

describe('lines sent to an agent session', () => {
  /** Every `acp_send` stays in flight until the test settles it. */
  function heldSends() {
    mocks.isTauri.mockReturnValue(true);
    const held: Array<{ sessionId: string; line: string; settle: (error?: Error) => void }> = [];
    mocks.invoke.mockImplementation((command: string, args: { sessionId: string; line: string }) => {
      if (command !== 'acp_send') throw new Error(`unexpected ${command}`);
      return new Promise<void>((resolve, reject) => {
        held.push({ ...args, settle: (error) => (error ? reject(error) : resolve()) });
      });
    });
    return held;
  }
  const handed = (held: ReturnType<typeof heldSends>) => held.map(({ sessionId, line }) => `${sessionId} ${line}`);

  it('hands Rust the next line of a session only once the one before settles, failed or not', async () => {
    const held = heldSends();
    const first = sendAcpLine('acp-order', 'first');
    const second = sendAcpLine('acp-order', 'second');
    const third = sendAcpLine('acp-order', 'third');
    expect(handed(held)).toEqual(['acp-order first']);

    held[0].settle(new Error('write-timeout'));
    await expect(first).rejects.toThrow('write-timeout');
    await vi.waitFor(() => expect(handed(held)).toEqual(['acp-order first', 'acp-order second']));
    held[1].settle();
    await expect(second).resolves.toBeUndefined();
    await vi.waitFor(() => expect(handed(held)).toHaveLength(3));
    held[2].settle();
    await expect(third).resolves.toBeUndefined();
    expect(handed(held)).toEqual(['acp-order first', 'acp-order second', 'acp-order third']);
  });

  it('hands on the turn of the line it came with, and none with another', async () => {
    const held = heldSends();
    const turn = { limit: 'follows', by: 'person' } as const;
    void sendAcpLine('acp-turn', 'prompt', turn);
    void sendAcpLine('acp-turn', 'cancel');
    held[0].settle();
    await vi.waitFor(() => expect(held).toHaveLength(2));
    held[1].settle();
    const sent = mocks.invoke.mock.calls.filter(([command]) => command === 'acp_send').slice(-2).map(([, args]) => args);
    expect(sent).toEqual([{ sessionId: 'acp-turn', line: 'prompt', handTurn: turn }, { sessionId: 'acp-turn', line: 'cancel' }]);
  });

  it('does not hold one session\'s line behind another session\'s', async () => {
    const held = heldSends();
    const waiting = sendAcpLine('acp-one', 'waiting');
    const other = sendAcpLine('acp-two', 'other');
    expect(handed(held)).toEqual(['acp-one waiting', 'acp-two other']);
    for (const send of held) send.settle();
    await Promise.all([waiting, other]);
  });
});

describe('adapter fetch bridge', () => {
  const progress = (overrides: Record<string, unknown>) => ({
    runtimeId: 'claude-acp',
    job: 'adapter',
    stage: 'downloading',
    received: 1024,
    total: null,
    note: null,
    at: Date.now(),
    ...overrides,
  });

  it('reports a fetch already running, then only this runtime\'s adapter bytes, and stops listening when it ends', async () => {
    mocks.isTauri.mockReturnValue(true);
    let finish: (value: string) => void = () => undefined;
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === 'acp_install_progress') return progress({ received: 7 });
      if (command === 'acp_prepare_adapter') return new Promise((resolve) => (finish = resolve));
      throw new Error(`unexpected ${command}`);
    });
    const seen: Array<number | null> = [];
    const fetched = prepareAcpAdapter('claude-acp', (bytes) => seen.push(bytes));
    await vi.waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith('acp_prepare_adapter', { runtimeId: 'claude-acp' }));

    events.handler?.({ payload: progress({ received: null }) });
    events.handler?.({ payload: progress({ received: 2048 }) });
    events.handler?.({ payload: progress({ runtimeId: 'codex-acp', received: 9 }) });
    events.handler?.({ payload: progress({ job: 'cli', stage: 'installing', received: 9 }) });
    events.handler?.({ payload: progress({ stage: 'done', received: null }) });
    finish('fetched');

    await expect(fetched).resolves.toBe('fetched');
    expect(seen).toEqual([7, null, 2048]);
    expect(events.unlistened).toBe(1);
  });

  it('on the web fetches nothing', async () => {
    await expect(prepareAcpAdapter('claude-acp', () => undefined)).resolves.toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
});
