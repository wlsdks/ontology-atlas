import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FixWorktreeDeleted, FixWorktreeLoss } from '@/shared/contract/workarounds';
import type { Became } from '@/shared/lib/atlas-client/act';

import { invokeOf, type ActFake } from '@/tests/helpers/fake-operations';
import { createFixDeletions } from './fix-deletions';

const rust = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  invoke: rust.invoke,
  Channel: class {
    onmessage: unknown;
    constructor(onmessage: unknown) {
      this.onmessage = onmessage;
    }
  },
}));

type Act = 'fix_worktree_delete';

const FIX = 'atlas/fix-focusLater-cart';
const NONE = { paths: [], more: 0 };
const NOTHING: FixWorktreeLoss = { stands: 'whole', worktree: '/w/fix', commits: [], moreCommits: 0, unnamedCommits: 0, uncommitted: NONE, leftOut: NONE, ignored: NONE, checked: NONE, deleted: 0 };
const SOME: FixWorktreeLoss = { ...NOTHING, ignored: { paths: ['notes/'], more: 0 } };
const done = (did: FixWorktreeDeleted): Became<Act>[] => [{ kind: 'done', did }];
const refusedWith = <Code extends string>(code: Code) => ({ code, class: 'changed', retry: { kind: 'never' } }) as const;

function deletionsOf({ shown = NOTHING, press = () => done('whole') }: { shown?: FixWorktreeLoss | ReturnType<ActFake<Act>['offer']>; press?: ActFake<Act>['press'] }) {
  const pressed = vi.fn(press);
  rust.invoke.mockImplementation(invokeOf({ fix_worktree_delete: { offer: () => ('worktree' in shown ? { shown } : shown), press: pressed } }));
  const heard = { onGone: vi.fn(), onLookAgain: vi.fn() };
  const deletions = createFixDeletions(heard);
  return { deletions, pressed, ...heard, now: () => deletions.read()[FIX] };
}

describe('deleting a fix', () => {
  beforeEach(() => vi.clearAllMocks());

  it('asks with what is lost, and deletes only once it is confirmed', async () => {
    const { deletions, pressed, onGone, onLookAgain, now } = deletionsOf({ shown: SOME });
    await deletions.ask(FIX);
    expect(now()).toEqual({ step: 'asking', loss: SOME, isChanged: false });
    expect(pressed).not.toHaveBeenCalled();

    await Promise.all([deletions.confirm(FIX), deletions.confirm(FIX)]);
    expect(pressed).toHaveBeenCalledOnce();
    expect(now()).toEqual({ step: 'deleted' });
    expect(onGone).toHaveBeenCalledExactlyOnceWith(FIX);
    expect(onLookAgain).toHaveBeenCalledOnce();
  });

  it('a question that was closed deletes nothing', async () => {
    const { deletions, pressed, now } = deletionsOf({});
    await deletions.ask(FIX);
    deletions.dismiss(FIX);
    await deletions.confirm(FIX);
    expect(now()).toBeUndefined();
    expect(pressed).not.toHaveBeenCalled();
  });

  it.each<[string, ActFake<Act>['press'], object, boolean]>([
    ['the branch stayed', () => done('branch-kept'), { step: 'branchKept' }, true],
    ['a part of it went', () => [{ kind: 'not-done', failure: refusedWith('fix-worktree-partly-deleted') }], { step: 'refused', code: 'fix-worktree-partly-deleted' }, false],
    ['nobody can tell', () => [{ kind: 'unknown' }], { step: 'unknown' }, false],
    ['the answer was lost', () => ({ refused: refusedWith('atlas-defect') }), { step: 'unknown' }, false],
  ])('says so when %s, and forgets the run only with its worktree', async (_how, press, said, isGone) => {
    const { deletions, onGone, onLookAgain, now } = deletionsOf({ press });
    await deletions.ask(FIX);
    await deletions.confirm(FIX);
    expect(now()).toEqual(said);
    expect(onGone).toHaveBeenCalledTimes(isGone ? 1 : 0);
    expect(onLookAgain).toHaveBeenCalledOnce();
  });

  it('asks again with what is there now when the fix changed after the question, and deletes nothing', async () => {
    const { deletions, onGone, now, pressed } = deletionsOf({ press: () => ({ refused: refusedWith('target-changed') }) });
    await deletions.ask(FIX);
    expect(now()).toMatchObject({ step: 'asking', isChanged: false });
    await deletions.confirm(FIX);
    expect(now()).toMatchObject({ step: 'asking', isChanged: true });
    expect(onGone).not.toHaveBeenCalled();
    await deletions.confirm(FIX);
    expect(pressed).toHaveBeenCalledTimes(2);
  });

  it('a refused look says why, and lets go of a fix that is no longer there', async () => {
    const kept = deletionsOf({ shown: { refused: refusedWith('fix-operation-open') } });
    await kept.deletions.ask(FIX);
    expect(kept.now()).toEqual({ step: 'refused', code: 'fix-operation-open' });
    expect(kept.onGone).not.toHaveBeenCalled();

    const gone = deletionsOf({ shown: { refused: refusedWith('fix-unknown') } });
    await gone.deletions.ask(FIX);
    expect(gone.onGone).toHaveBeenCalledExactlyOnceWith(FIX);
    expect(gone.onLookAgain).toHaveBeenCalledOnce();
  });

  it('unasked, deletes a worktree that holds nothing and keeps the run, which says why it is over', async () => {
    const { deletions, onGone, onLookAgain, now } = deletionsOf({});
    await deletions.deleteIfEmpty(FIX);
    expect(now()).toEqual({ step: 'deleted' });
    expect(onGone).not.toHaveBeenCalled();
    expect(onLookAgain).toHaveBeenCalledOnce();
  });

  it.each<[string, FixWorktreeLoss]>([
    ['a commit', { ...NOTHING, commits: [{ sha: 'c1', subject: 'Fix' }] }],
    ['an uncommitted file', { ...NOTHING, uncommitted: { paths: ['a.ts'], more: 0 } }],
    ['a file left out', { ...NOTHING, leftOut: { paths: ['.mcp.json'], more: 0 } }],
    ['an ignored file', SOME],
    ['a commit of no branch', { ...NOTHING, unnamedCommits: 1 }],
    ['a file its check changed', { ...NOTHING, checked: { paths: ['a.ts'], more: 0 } }],
    ['less than Atlas made', { ...NOTHING, deleted: 1 }],
    ['what a stop left', { ...NOTHING, stands: 'half-deleted' }],
  ])('unasked, keeps a worktree that holds %s', async (_what, shown) => {
    const { deletions, pressed, now } = deletionsOf({ shown });
    await deletions.deleteIfEmpty(FIX);
    expect(now()).toEqual({ step: 'holdsWork', loss: shown });
    expect(pressed).not.toHaveBeenCalled();
  });
});
