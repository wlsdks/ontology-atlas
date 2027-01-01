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

const resting = (id: string, change: Partial<StartedTask> = {}): StartedTask => ({ ...startedTask, id, terminals: [], ...change });

/** The desk of a run of Atlas that has just begun. */
async function start() {
  vi.resetModules();
  return (await import('./desk')).workDesk;
}

beforeEach(() => {
  localStorage.clear();
  Object.assign(env, { listed: [resting('here')], lost: [] });
  for (const task of ['here', 'gone']) keepUnsentWords(`talk-box:${task}`, 'And the tests?');
});

it('lets go, once it starts, of what was written to a task that left the list while Atlas was off', async () => {
  await (await start()).refresh();
  await vi.waitFor(() => expect(unsentPlaces('talk-box:')).toEqual(['talk-box:here']));
});

it('keeps it while a line of the list cannot be read, which may be that of the task', async () => {
  env.lost = [{ id: null, why: 'unreadable' }];
  await (await start()).refresh();
  await new Promise((done) => setTimeout(done));
  expect(unsentWords('talk-box:gone')).toBe('And the tests?');
});

it('has quitting ask about words to a task the next run will not list, and not about those it will', async () => {
  const desk = await start();
  const { holdsKeptWords } = await import('@/shared/lib/navigation/kept-words');
  await desk.refresh();
  expect(holdsKeptWords()).toBe(false);
  env.listed = [resting('here', { isKept: false, place: { is: 'gone' } as StartedTask['place'] })];
  await desk.refresh();
  expect(holdsKeptWords()).toBe(true);
});
