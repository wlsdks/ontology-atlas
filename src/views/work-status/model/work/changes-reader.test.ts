import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { StartedWorkChangesOutput } from '@/shared/contract/work-changes';
import type { Reply } from '@/shared/lib/atlas-client/call';

import { changesOf, createChangesReader, WRITING_REST_MS } from './changes-reader';
import { changesIn, counted, folder } from './task-changes.fixture';

type Answer = Reply<StartedWorkChangesOutput>;
const about = (added: number, map: 'read' | 'unread' = 'read'): Answer => ({
  kind: 'ok',
  value: { kind: 'read', map, tasks: [{ task: 't', read: changesIn([{ of: folder('src'), files: [counted('src/a.ts', added, 0)] }]) }] },
});
const failed: Answer = { kind: 'failed', failure: { code: 'bridge-broken', class: 'defect', retry: { kind: 'never' } } };

const TASK = { id: 't', repository: '/shop', place: { is: 'there' } } as const;
const at = (revision: number) => ({ repositories: ['/shop'], map: { openId: 1, revision, look: 0 } });

function reading() {
  const waiting: ((answer: Answer) => void)[] = [];
  const ask = vi.fn(() => new Promise<Answer>((settle) => waiting.push(settle)));
  const reader = createChangesReader(ask, () => Date.now());
  const settle = async (answer: Answer) => {
    waiting.shift()!(answer);
    await vi.advanceTimersByTimeAsync(0);
  };
  const added = () => {
    const read = changesOf(reader.read(), TASK, '/shop');
    return read?.kind === 'read' ? read.total.added : (read?.kind ?? null);
  };
  return { ask, reader, settle, added };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('asks one question at a time, and of those that came meanwhile only the newest', async () => {
  const { ask, reader, settle, added } = reading();
  for (const revision of [1, 2, 3]) reader.want(at(revision));
  expect(ask).toHaveBeenCalledTimes(1);
  await settle(about(5));
  expect(added()).toBe(5);
  expect(ask.mock.calls).toEqual([['/shop', at(1).map], ['/shop', at(3).map]]);
  await settle(about(6));
  expect(ask).toHaveBeenCalledTimes(2);
  expect(added()).toBe(6);
});

it('rests between questions about files that are being written, but not before a person’s own', async () => {
  const { ask, reader, settle } = reading();
  reader.want(at(1));
  await settle(about(1));
  reader.want(at(1), WRITING_REST_MS);
  await vi.advanceTimersByTimeAsync(WRITING_REST_MS - 1);
  expect(ask).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(ask).toHaveBeenCalledTimes(2);
  await settle(about(2));
  reader.want(at(1), WRITING_REST_MS);
  reader.want(at(1));
  expect(ask).toHaveBeenCalledTimes(3);
});

it('asks nothing that was still waiting once Work is left', async () => {
  const { ask, reader, settle } = reading();
  reader.want(at(1));
  reader.want(at(2));
  reader.stop();
  await settle(about(1));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(ask).toHaveBeenCalledTimes(1);
});

it('keeps an answer through a failure, and says a failure where none stands', async () => {
  const { reader, settle, added } = reading();
  reader.want(at(1));
  await settle(failed);
  expect(added()).toBe('unread');
  reader.want(at(1));
  await settle(about(4));
  reader.want(at(1));
  await settle(failed);
  expect(added()).toBe(4);
});

it('shows no files under folders alone while the map’s newer state is about to be asked', async () => {
  const { reader, settle, added } = reading();
  reader.want(at(1));
  await settle(about(4));
  reader.want(at(1));
  reader.want(at(2));
  await settle(about(9, 'unread'));
  expect(added()).toBe(4);
  await settle(about(9));
  expect(added()).toBe(9);
});

it('says a worktree is gone only while it is, not once it was brought back', async () => {
  const { reader, settle } = reading();
  reader.want(at(1));
  await settle({ kind: 'ok', value: { kind: 'read', map: 'read', tasks: [{ task: 't', read: { kind: 'not-read', why: 'gone' } }] } });
  expect(changesOf(reader.read(), { ...TASK, place: { is: 'gone', branchIsThere: true } }, '/shop')).toEqual({ kind: 'not-read', why: 'gone', askedAtMs: expect.any(Number) });
  expect(changesOf(reader.read(), TASK, '/shop')).toBeNull();
});
