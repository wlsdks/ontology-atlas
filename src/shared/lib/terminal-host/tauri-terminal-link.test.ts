import { beforeEach, describe, expect, it, vi } from 'vitest';

const native = vi.hoisted(() => ({ invoke: vi.fn(), tauri: true }));

vi.mock('@tauri-apps/api/core', () => ({
  invoke: native.invoke,
  isTauri: () => native.tauri,
  Channel: class {
    onmessage: (message: ArrayBuffer) => void;
    constructor(onmessage: (message: ArrayBuffer) => void) {
      this.onmessage = onmessage;
    }
  },
}));

import { terminalLink, terminalRunsProgram } from './tauri-terminal-link';

interface Host {
  /** The attach a page listens by, and what it is sent. */
  shown: { attach: number; send: (text: string) => void } | null;
  typed: string[];
  /** What Rust says of a program beside the shell. */
  runsProgram: boolean | null;
  calls: [string, Record<string, unknown>][];
}

/** Answers as the Rust side does: one page at a time, and an old number detaches nothing. */
function host(answer: (command: string) => Promise<void> = async () => {}): Host {
  const state: Host = { shown: null, typed: [], runsProgram: false, calls: [] };
  let attaches = 0;
  native.invoke.mockImplementation(async (command: string, args: Record<string, unknown>) => {
    state.calls.push([command, args]);
    let attach = 0;
    if (command === 'terminal_attach') {
      const { onmessage } = args.output as { onmessage: (message: ArrayBuffer) => void };
      attach = attaches += 1;
      state.shown = { attach, send: (text) => onmessage(new TextEncoder().encode(text).buffer as ArrayBuffer) };
    }
    if (command === 'terminal_detach' && state.shown?.attach === args.attach) state.shown = null;
    await answer(command);
    if (command === 'terminal_write') state.typed.push(args.text as string);
    return command === 'terminal_attach' ? { attach, cols: 90, rows: 29 } : state.runsProgram;
  });
  return state;
}

const text = (seen: Uint8Array[]) => seen.map((bytes) => new TextDecoder().decode(bytes));
const never = () => expect.unreachable('nothing was to be told');
const settled = () => new Promise((resolve) => setTimeout(resolve));

describe('terminalLink', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    native.tauri = true;
  });

  it('hands over bytes as they come, the empty end included, and confirms what was drawn', async () => {
    const rust = host();
    const link = terminalLink('t1');
    const seen: Uint8Array[] = [];
    link.listen(vi.fn(), (bytes) => seen.push(bytes), never);
    await settled();
    rust.shown!.send('한글');
    rust.shown!.send('');
    expect(text(seen)).toEqual(['한글', '']);
    link.drawn(6);
    link.resize(80, 24);
    expect(rust.calls.slice(1)).toEqual([
      ['terminal_drawn', { id: 't1', bytes: 6 }],
      ['terminal_resize', { id: 't1', cols: 80, rows: 24 }],
    ]);
  });

  it('tells the size the bytes were written for before the bytes that came with the attach', async () => {
    const rust = host(async (command) => { if (command === 'terminal_attach') rust.shown!.send('early'); });
    const heard: string[] = [];
    terminalLink('t1').listen((cols, rows) => heard.push(`${cols}x${rows}`), (bytes) => heard.push(...text([bytes])), never);
    await settled();
    rust.shown!.send('late');
    expect(heard).toEqual(['90x29', 'early', 'late']);
  });

  it('keeps what is typed in order and gathers it while a call is under way', async () => {
    const rust = host();
    const link = terminalLink('t1');
    const first = link.write('a');
    await Promise.resolve();
    await Promise.all([first, link.write('b'), link.write('c')]);
    expect(rust.typed).toEqual(['a', 'bc']);
  });

  it('refuses the text that was refused and types what comes after it', async () => {
    let refusals = 1;
    const rust = host(async () => {
      if (refusals-- > 0) throw 'terminal-input-full';
    });
    const link = terminalLink('t1');
    await expect(link.write('lost')).rejects.toMatchObject({ code: 'terminal-input-full' });
    await link.write('kept');
    expect(rust.typed).toEqual(['kept']);
  });

  it('detaches at the stop, whether or not the attach was answered by then', async () => {
    const rust = host();
    const stop = terminalLink('t1').listen(vi.fn(), never, never);
    stop();
    await settled();
    expect(rust.shown).toBeNull();
    expect(rust.calls.at(-1)).toEqual(['terminal_detach', { id: 't1', attach: 1 }]);
  });

  it('leaves the newer listener alone when the older one stops late', async () => {
    const rust = host();
    const link = terminalLink('t1');
    const seen: Uint8Array[] = [];
    const stopFirst = link.listen(vi.fn(), never, never);
    stopFirst();
    link.listen(vi.fn(), (bytes) => seen.push(bytes), never);
    await settled();
    expect(rust.calls.map(([command]) => command)).toEqual(['terminal_attach', 'terminal_attach', 'terminal_detach']);
    stopFirst();
    await settled();
    rust.shown!.send('on');
    expect(text(seen)).toEqual(['on']);
  });

  it('tells a program beside the shell, and keeps "cannot be told" apart from no', async () => {
    const rust = host();
    for (const answer of [true, false, null]) {
      rust.runsProgram = answer;
      expect(await terminalRunsProgram('t1')).toBe(answer);
    }
    expect(rust.calls[0]).toEqual(['terminal_runs_program', { id: 't1' }]);
    native.tauri = false;
    await expect(terminalRunsProgram('t1')).rejects.toMatchObject({ code: 'terminal-not-supported' });
  });

  it('tells the listener a refusal, and outside the app that there are no terminals', async () => {
    host(async () => {
      throw 'terminal-unknown';
    });
    const problems: unknown[] = [];
    terminalLink('gone').listen(vi.fn(), never, (problem) => problems.push(problem));
    await settled();
    native.tauri = false;
    const link = terminalLink('t1');
    link.listen(vi.fn(), never, (problem) => problems.push(problem));
    await settled();
    expect(problems).toMatchObject([{ code: 'terminal-unknown' }, { code: 'terminal-not-supported' }]);
    await expect(link.write('a')).rejects.toMatchObject({ code: 'terminal-not-supported' });
  });
});
