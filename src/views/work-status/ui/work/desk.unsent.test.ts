// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

import { keepUnsentWords, unsentPlaces, unsentWords } from '@/shared/lib/agent-chat/unsent-words';
import type { LostLine, StartedTask } from '@/shared/lib/started-work/started-work-link';
import { scriptedStartedWork, startedTask } from '@/shared/lib/started-work/started-work.fixture';

const env = vi.hoisted(() => ({ listed: [] as unknown[], lost: [] as unknown[] }));
vi.mock('@/shared/lib/started-work/tauri-started-work-link', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  startedWorkLink: scriptedStartedWork({
    list: async () => ({ is: 'done', value: env.listed as StartedTask[] }),
    lost: async () => ({ is: 'done', value: env.lost as LostLine[] }),
  }),
}));

const NOTES = JSON.stringify({ notes: [{ id: 'n1', path: 'a.ts', lines: [{ before: 1, after: 1, change: 'same', text: 'x' }], words: 'Keep the old one.', isChanged: false }], writing: null });
const resting = (id: string, change: Partial<StartedTask> = {}): StartedTask => ({ ...startedTask, id, terminals: [], ...change });

/** The desk of a run of Atlas that has just begun. */
async function start() {
  vi.resetModules();
  return (await import('./desk')).workDesk;
}

beforeEach(() => {
  localStorage.clear();
  Object.assign(env, { listed: [resting('here')], lost: [] });
  for (const task of ['here', 'gone']) {
    keepUnsentWords(`talk-box:${task}`, 'And the tests?');
    keepUnsentWords(`line-notes:${task}`, NOTES);
  }
});

it('lets go, once it starts, of what was written to a task that left the list while Atlas was off', async () => {
  await (await start()).refresh();
  await vi.waitFor(() => expect([...unsentPlaces('talk-box:'), ...unsentPlaces('line-notes:')]).toEqual(['talk-box:here', 'line-notes:here']));
});

it('keeps it while a line of the list cannot be read, which may be that of the task', async () => {
  env.lost = [{ id: null, why: 'unreadable' }];
  await (await start()).refresh();
  await new Promise((done) => setTimeout(done));
  expect([unsentWords('talk-box:gone'), unsentWords('line-notes:gone')]).toEqual(['And the tests?', NOTES]);
});

it.each(['talk-box', 'line-notes'])('has quitting ask about words to a task the next run will not list, and not about those it will (%s)', async (place) => {
  for (const task of ['here', 'gone']) keepUnsentWords(`${place === 'talk-box' ? 'line-notes' : 'talk-box'}:${task}`, '');
  const desk = await start();
  const { holdsKeptWords } = await import('@/shared/lib/navigation/kept-words');
  await desk.refresh();
  expect(holdsKeptWords()).toBe(false);
  env.listed = [resting('here', { isKept: false, place: { is: 'gone' } as StartedTask['place'] })];
  await desk.refresh();
  expect(holdsKeptWords()).toBe(true);
});
