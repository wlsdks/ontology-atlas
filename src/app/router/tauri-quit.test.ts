// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const invoke = vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>();
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => invoke }));

const said = () => invoke.mock.calls.map(([, args]) => args);
const NOTHING = { schedules: null, isAtWork: false, kept: { terminals: 0, chats: 0, words: false }, installedUpdate: null, endsWithWindow: false, agentsAfterQuit: 'ask', tellsOfWaits: false, tellsOfWorkOverMinutes: null, tellsOfTaskEnds: false, noticesSound: false, keepsAwake: false, comesOut: { forWaits: false, forFailures: false, afterWorkMinutes: null, forNews: false, forShows: false }, language: null, lastRun: null };

async function page() {
  const { followWhatRustKnows, tellQuitAsks } = await import('./tauri-quit');
  const { knowForClosedWindow } = await import('@/shared/lib/desktop-shell/closed-window');
  const { closingPreference } = await import('@/shared/lib/preferences/closing-preference');
  const { folderHolds } = await import('@/shared/lib/agent-chat/folder-holds');
  return { followWhatRustKnows, tellQuitAsks, know: knowForClosedWindow, closingPreference, folderHolds };
}

beforeEach(() => {
  vi.resetModules();
  window.localStorage.clear();
  invoke.mockReset().mockResolvedValue(null);
});

it('says at the start that the schedules are not read yet, and each change of it once', async () => {
  const { know, tellQuitAsks } = await page();
  const tell = () => tellQuitAsks();
  await tell();
  await tell();
  know({ schedules: { isRunning: false, nextAt: null } });
  await tell();
  know({ schedules: { isRunning: true, nextAt: 5 } });
  await tell();
  expect(said()).toEqual([
    { held: false, asks: false, closedWindow: NOTHING },
    { held: false, asks: false, closedWindow: { ...NOTHING, schedules: { isRunning: false, nextAt: null } } },
    { held: false, asks: false, closedWindow: { ...NOTHING, schedules: { isRunning: true, nextAt: 5 } } },
  ]);
});

it('says what goes on or waits in the page, for the line at a closing', async () => {
  const { tellQuitAsks } = await page();
  const { holdRunning } = await import('@/shared/lib/navigation/running-things');
  holdRunning('terminals', 2);
  holdRunning('chats', 1);
  const { holdWords } = await import('@/shared/lib/navigation/kept-words');
  holdWords('a-commit-message', true);
  await tellQuitAsks();
  expect(said()).toEqual([{ held: true, asks: true, closedWindow: { ...NOTHING, kept: { terminals: 2, chats: 1, words: true } } }]);
});

it('says the newest once the message under way has arrived', async () => {
  const { tellQuitAsks } = await page();
  const { holdWords } = await import('@/shared/lib/navigation/kept-words');
  holdWords('a-commit-message', true);
  let arrive = () => {};
  invoke.mockImplementationOnce(() => new Promise((resolve) => { arrive = () => resolve(null); }));
  const first = tellQuitAsks();
  holdWords('a-commit-message', false);
  await tellQuitAsks();
  arrive();
  await first;
  expect(said().map((args) => args?.held)).toEqual([true, false]);
});

it('says what would be cut off and what the person chose, whenever it changes', async () => {
  const { closingPreference, folderHolds, followWhatRustKnows, know, tellQuitAsks } = await page();
  const tell = vi.fn(() => void tellQuitAsks());
  const stop = followWhatRustKnows(tell);
  const expectSaid = (closedWindow: object) => vi.waitFor(() => expect(said().at(-1)).toEqual({ held: false, asks: false, closedWindow: { ...NOTHING, ...closedWindow } }));
  folderHolds.tell('built-in', [{ key: 'a', folder: '/a', waiting: true, stop: null, yields: false }]);
  await expectSaid({ isAtWork: true });
  folderHolds.tell('built-in', []);
  await expectSaid({});
  const { holdPage } = await import('@/shared/lib/desktop-shell/closed-window');
  holdPage('a', true);
  holdPage('b', true);
  holdPage('a', false);
  await expectSaid({ isAtWork: true });
  holdPage('b', false);
  await expectSaid({});
  know({ isInstalling: true });
  await expectSaid({ isAtWork: true });
  know({ isInstalling: false, installedUpdate: '2.20.0' });
  await expectSaid({ installedUpdate: '2.20.0' });
  know({ language: 'ko' });
  await expectSaid({ installedUpdate: '2.20.0', language: 'ko' });
  know({ language: null });
  const { agentsAfterQuitPreference } = await import('@/shared/lib/preferences/agents-after-quit-preference');
  agentsAfterQuitPreference.write('goOn');
  await expectSaid({ installedUpdate: '2.20.0', agentsAfterQuit: 'goOn' });
  agentsAfterQuitPreference.write('ask');
  closingPreference.write('quit');
  await expectSaid({ installedUpdate: '2.20.0', endsWithWindow: true });
  stop();
  closingPreference.write('stay');
  expect(tell).toHaveBeenCalledTimes(11);
});
