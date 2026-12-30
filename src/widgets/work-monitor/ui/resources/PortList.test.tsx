import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stopServer, type ServerStop } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';

import { FIXTURE_NOW_MS, sessionOf } from '../../model/monitor.fixture';
import { ANSWER_GUARD_MS } from '../ask/use-answer-guard';
import type { PortLine } from './port-lines';
import { PortList } from './PortList';
import { askToStop, confirmStop, forgetPorts, leaveQuestion } from './stop-run';

vi.mock('@/shared/lib/work-status/tauri-work-status', () => ({ stopServer: vi.fn() }));
const stop = vi.mocked(stopServer);

const ROOT = '/sample/repo';
const server = (pid: number) => ({ pid, startSecond: 41, ports: [3000], sessionPid: 7 });
const line = (port: number, number: number, id: number): PortLine => ({ key: `${port}:k${number}`, ports: [port], session: sessionOf(number), holder: 'session', isServer: true, isAirplay: false, tool: 'node', name: null, app: null, script: null, folder: `sample-${number}`, worktreeId: null, startedAtMs: FIXTURE_NOW_MS - 41 * 60_000, memoryBytes: 0.4 * 1024 ** 3, server: server(id) });
const LINES = [line(3000, 1, 11), line(5173, 2, 12)];
const list = (lines = LINES, offersStand = true, begunAfterMs: number | null = null) => (
  <IntlProvider locale="en" messages={en}>
    <PortList root={ROOT} lines={lines} begunAfterMs={begunAfterMs} notRead="" selected={null} offersStand={offersStand} dim={false} nowMs={FIXTURE_NOW_MS} />
  </IntlProvider>
);
const buttons = () => screen.getAllByTestId('monitor-stop-server');
const yes = () => screen.getByTestId('monitor-stop-confirm');
const cancel = () => screen.getByTestId('monitor-stop-cancel');
const question = () => screen.queryByTestId('monitor-stop-question');
const press = (button: HTMLElement) => {
  fireEvent.pointerDown(button);
  fireEvent.click(button);
};
const answers = async (outcome: ServerStop) => {
  stop.mockResolvedValueOnce(outcome);
  await act(async () => press(yes()));
};

let top = 0;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  top = 100;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => new DOMRect(20, top, 150, 28));
  stop.mockReset();
  HTMLElement.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  act(forgetPorts);
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const outside = (ports: number[], patch: Partial<PortLine> = {}): PortLine => ({ key: `${ports[0]}:outside`, ports, session: null, holder: 'outside', isServer: true, isAirplay: false, tool: 'node', name: null, app: null, script: null, folder: null, worktreeId: null, startedAtMs: null, memoryBytes: null, server: null, ...patch });
const words = () => screen.getAllByTestId('monitor-port').map(row => row.textContent);

describe('a row', () => {
  it('says what the program is, where, for whom and for how long', () => {
    const ago = (ms: number) => ({ startedAtMs: FIXTURE_NOW_MS - ms });
    const hour = 3_600_000;
    render(list([
      line(5173, 4, 11),
      outside([3000], { holder: 'outsideAgent', folder: 'storefront', ...ago(hour + 8 * 60_000) }),
      outside([3001], { holder: 'agent', ...ago(12_000) }),
      outside([3110, 3111], { script: 'serve-built-folder.mjs', folder: 'needs-context', ...ago(2 * hour) }),
      outside([5000, 7000], { holder: 'macos', isServer: false, isAirplay: false, tool: 'other', name: 'AirPlay Receiver', ...ago(49 * hour) }),
      outside([11434], { isServer: false, isAirplay: false, tool: 'other', name: 'Ollama', ...ago(24 * hour) }),
      outside([9229]),
    ]));
    expect(words()).toEqual([
      'sample-4Node.js5173running 41 minStop',
      'storefrontNode.js3000running 1 h 8 min',
      'Node.js3001running 12 s',
      'needs-contextserve-built-folder.mjs31103111running 2 h',
      'Node.js9229',
      'AirPlay ReceivermacOS50007000over 2 days',
      'Ollama11434over 1 day',
    ]);
    expect(screen.getAllByRole('list').map(each => each.getAttribute('aria-labelledby')).map(id => document.getElementById(id!)!.textContent)).toEqual(['4Sample session 4', 'Agent outside this repository', 'An agent', 'Outside sessions', 'Apps and macOS']);
    expect(within(screen.getByRole('list', { name: 'Apps and macOS' })).getAllByTestId('monitor-port')).toHaveLength(2);
  });

  it('names two ports and counts the rest, all of them once the keyboard is on the count and in its spoken name', async () => {
    render(list([outside(Array.from({ length: 11 }, (_, index) => 4000 + index), { script: 'serve.mjs' })]));
    const more = screen.getByTestId('monitor-more-ports');
    expect(more.textContent).toBe('+94002 4003 4004 4005 4006 4007 4008 4009 4010');
    act(() => more.focus());
    expect(screen.getAllByText('4000 4001 4002 4003 4004 4005 4006 4007 4008 4009 4010').length).toBeGreaterThan(0);
  });
});

describe('a server on several ports', () => {
  const vite = { ...line(4400, 1, 11), ports: [4400, 24678] };

  it('is asked about with every port, in the question and on its button', () => {
    render(list([vite]));
    expect(buttons()[0]!.getAttribute('aria-label')).toBe('Stop server :4400, :24678');
    press(buttons()[0]!);
    expect(question()!.textContent).toContain('Stop the server on :4400, :24678?');
  });

  it('keeps its first line while the question stands under it', () => {
    render(list([vite]));
    press(buttons()[0]!);
    const row = screen.getByTestId('monitor-port');
    expect(row.textContent).toMatch(/^sample-1Node\.js440024678running 41 minStop/);
    expect(row.contains(question())).toBe(true);
  });
});

describe('a port pressed in the toolbar', () => {
  it('is not the second press of the hand that asked', () => {
    render(list());
    press(buttons()[0]!);
    expect(document.activeElement).toBe(cancel());
    vi.advanceTimersByTime(ANSWER_GUARD_MS - 1);
    press(yes());
    expect(stop).not.toHaveBeenCalled();
    expect(question()).not.toBeNull();
  });

  it('is not a key held down from before, nor a press on a question that just moved', () => {
    render(list());
    press(buttons()[0]!);
    vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
    expect(fireEvent.keyDown(yes(), { key: 'Enter', repeat: true })).toBe(false);
    top = 164;
    press(yes());
    expect(stop).not.toHaveBeenCalled();
  });

  it('is sent once, for the server the question was drawn from, whatever is listed since', async () => {
    const { rerender } = render(list());
    press(buttons()[0]!);
    rerender(list([line(2000, 1, 30), line(3000, 1, 31), line(5173, 2, 12)]));
    expect(screen.getAllByTestId('monitor-port').map(row => row.dataset.port)).toEqual(['3000', '5173']);
    vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
    let settle = (_: ServerStop) => {};
    stop.mockReturnValueOnce(new Promise(resolve => { settle = resolve; }));
    const button = yes();
    press(button);
    press(button);
    expect(stop.mock.calls).toEqual([[ROOT, server(11)]]);
    expect(buttons().every(each => (each as HTMLButtonElement).disabled)).toBe(true);
    await act(async () => settle({ kind: 'not-stopped', code: 'server-gone' }));
    expect(screen.getByTestId('monitor-stop-outcome').textContent).toContain('this server had already ended');
  });

  it('counts once however often it is given, and not at all for a question that was left', async () => {
    const [asked] = LINES as [PortLine];
    const drawn = { line: asked, server: asked.server!, sessionNumber: 1, step: null, refused: null };
    stop.mockResolvedValue({ kind: 'not-stopped', code: 'server-gone' });
    askToStop(ROOT, drawn);
    leaveQuestion();
    await confirmStop(drawn);
    expect(stop).not.toHaveBeenCalled();
    askToStop(ROOT, drawn);
    await Promise.all([confirmStop(drawn), confirmStop(drawn)]);
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('asks again when nothing was sent and says why, with Cancel focused and the guard anew', async () => {
    render(list());
    press(buttons()[0]!);
    for (const [index, code] of (['another-atlas', 'cannot-record', 'cannot-lock-record', 'app-closing', 'act-busy', 'atlas-defect'] as const).entries()) {
      vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
      await answers({ kind: 'not-stopped', code });
      expect(question()!.textContent).toContain('Nothing was stopped on :3000.');
      expect(question()!.textContent).toContain(en.failures[code]);
      expect(document.activeElement).toBe(cancel());
      press(yes());
      expect(stop).toHaveBeenCalledTimes(index + 1);
    }
  });
});

describe('what a stop answered', () => {
  const GB = 1024 ** 3;
  const says = async (outcome: ServerStop) => {
    render(list([{ ...LINES[0]!, ports: [3000, 24678] }, LINES[1]!]));
    press(buttons()[0]!);
    vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
    await answers(outcome);
    return screen.getByTestId('monitor-stop-outcome').textContent;
  };

  it.each([
    [{ kind: 'stopped', memoryBytes: null }, ':3000, :24678 stopped'],
    [{ kind: 'stopped', memoryBytes: 0.09 * GB }, ':3000, :24678 stopped'],
    [{ kind: 'stopped', memoryBytes: 0.1 * GB }, ':3000, :24678 stopped · 0.1 GB came back'],
    [{ kind: 'still-running', ports: [24678] }, 'The server on :24678 is still running. Stop it in the terminal of session 1.'],
    [{ kind: 'port-closed', memoryBytes: 0.4 * GB }, 'The server closed :3000, :24678 but is still running, with 0.4 GB. If it stays, stop it in the terminal of session 1.'],
    [{ kind: 'port-closed', memoryBytes: 0.01 * GB }, 'The server closed :3000, :24678 but is still running. If it stays, stop it in the terminal of session 1.'],
    [{ kind: 'port-held', ports: [3000] }, 'The server stopped, but another program uses :3000.'],
    [{ kind: 'again', ports: [3000] }, 'Session 1 started :3000 again.'],
  ] satisfies [ServerStop, string][])('says %j with the ports that are held, and memory only from 0.1 GB', async (outcome, words) => {
    expect(await says(outcome)).toBe(words);
  });

  it('asks about no memory it would tell as 0.0 GB', () => {
    render(list([{ ...LINES[0]!, memoryBytes: 0.03 * GB }]));
    press(buttons()[0]!);
    expect(question()!.textContent).not.toContain('GB');
  });

  it('keeps the row of a server that closed its port once the list has it no more', async () => {
    const view = render(list());
    press(buttons()[0]!);
    vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
    await answers({ kind: 'port-closed', memoryBytes: 0.4 * GB });
    expect(buttons(), 'a stop of a server without a port is refused').toHaveLength(1);
    view.rerender(list([LINES[1]!], true, Date.now()));
    expect(screen.getByTestId('monitor-stop-outcome').textContent).toContain('0.4 GB');
    expect(buttons()).toHaveLength(1);
  });
});

describe('a stop whose port could not be checked', () => {
  it('says the server ended and what is not known, and offers no second stop', async () => {
    render(list());
    press(buttons()[0]!);
    vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
    await answers({ kind: 'ended-unchecked' });
    expect(screen.getByTestId('monitor-stop-outcome').textContent).toBe(en.workStatus.act.devServer.endedUnchecked.replace('{port}', '3000'));
    expect(buttons()).toHaveLength(1);
  });

  it('says a stop was only asked for when nothing could be checked, and leaves its button', async () => {
    const view = render(list());
    press(buttons()[0]!);
    vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
    await answers({ kind: 'unknown' });
    expect(screen.getByTestId('monitor-stop-outcome').textContent).toBe(en.workStatus.act.devServer.sentUnchecked.replace('{port}', '3000'));
    expect(buttons()).toHaveLength(2);
    view.rerender(list(LINES, true, Date.now()));
    expect(screen.queryByTestId('monitor-stop-outcome')).toBeNull();
  });
});

describe('a question left', () => {
  it('by Cancel gives the keyboard back to its Stop button', () => {
    render(list());
    press(buttons()[1]!);
    vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
    press(cancel());
    expect(question()).toBeNull();
    expect(document.activeElement).toBe(buttons()[1]);
  });

  it('by hiding the page closes unsaid, and its button takes the keyboard once offers stand again', () => {
    const { rerender } = render(list());
    press(buttons()[0]!);
    rerender(list(LINES, false));
    expect(question()).toBeNull();
    expect(screen.queryByTestId('monitor-stop-outcome')).toBeNull();
    expect((buttons()[0] as HTMLButtonElement).disabled).toBe(true);
    rerender(list([line(3000, 1, 41), line(5173, 2, 42)]));
    expect(document.activeElement).toBe(buttons()[0]);
    expect(stop).not.toHaveBeenCalled();
  });
});
