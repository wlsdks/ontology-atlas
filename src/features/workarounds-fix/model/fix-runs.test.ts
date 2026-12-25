import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { FixVerdict } from '@/shared/lib/workarounds';

import { createChatDraftStore, EMPTY_CHAT_DRAFT, forgetChatDraft } from '@/shared/lib/agent-chat/chat-drafts';
import { EMPTY_BOX } from '@/shared/lib/agent-chat/message-box';

import { createFixRunsStore, type FixRunsStore, type FixStage } from './fix-runs';

const bridge = {
  startWorkaroundFix: vi.fn(),
  prepareWorkaroundFixCheck: vi.fn(),
  judgeWorkaroundFix: vi.fn(),
  workaroundFixTaskAgain: vi.fn(),
};

const deletions = { deleteIfEmpty: vi.fn(async () => {}), dismiss: vi.fn() };

const FIX = 'atlas/fix-focusLater-cart';
const LINE = 'ATLAS-CHECK-RESULT {"check":"pnpm vitest run a.test.ts","old":"fail","new":"pass"}';
const LISTED = { placeId: 'concept:cart', shape: 'focusLater', agent: 'Agent', worktree: '/w/fix', vaultRoot: '/vault' } as const;
const FIXED: FixVerdict = { kind: 'fixed', before: 21, after: 9, removed: [], check: 'pnpm vitest run a.test.ts' };

let latest: FixRunsStore;
/** The name of the first fix's conversation as it stands, which its panel tells the store with every report. */
const keyOf = (stage: FixStage) => latest.read().runs[0]!.conversations[stage]!.key;

function started() {
  bridge.startWorkaroundFix.mockResolvedValue({ fixId: FIX, branch: FIX, worktree: '/w/fix', baseCommit: 'c1', brief: 'Fix it.' });
  bridge.prepareWorkaroundFixCheck.mockResolvedValue({ fixId: FIX, baseWorktree: '/w/base', worktree: '/w/fix', checkFiles: ['a.test.ts'], brief: 'Check it.', leftOut: [] });
  bridge.judgeWorkaroundFix.mockResolvedValue(FIXED);
  const onFixesChanged = vi.fn();
  const store = createFixRunsStore({ onFixesChanged, deletions, now: () => 0, bridge });
  latest = store;
  return { store, onFixesChanged, run: () => store.read().runs[0]! };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('a fix run', () => {
  beforeEach(() => vi.clearAllMocks());

  it('briefs the fixing conversation in the worktree, checks in a fresh one on the base, and holds Rust’s verdict', async () => {
    const { store, onFixesChanged, run } = started();
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    expect(run()).toMatchObject({ phase: 'working', branch: FIX, conversations: { fixing: { cwd: '/w/fix', request: { text: 'Fix it.' } } } });
    expect(store.read()).toMatchObject({ shown: { fixId: FIX, stage: 'fixing' }, opensDock: true });
    store.dockOpened();

    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: 'Done.' });
    await settle();
    expect(run()).toMatchObject({ phase: 'checking', check: 'a.test.ts', conversations: { checking: { cwd: '/w/base', request: { text: 'Check it.' } } } });
    const stays = { shown: { fixId: FIX, stage: 'fixing' }, opensDock: false };
    expect(store.read(), 'no press asked for the check').toMatchObject(stays);

    store.turnEnded(keyOf('checking'), { ended: 'answered', agentText: `Ran both.\n\`${LINE}\`` });
    await settle();
    expect(bridge.judgeWorkaroundFix).toHaveBeenCalledWith(FIX, LINE);
    expect(run()).toMatchObject({ phase: 'result', verdict: FIXED });
    expect(store.read()).toMatchObject(stays);
    expect(onFixesChanged).toHaveBeenCalledTimes(2);
  });

  it('judges a branch that changed no check file without a checking conversation', async () => {
    const { store, run } = started();
    bridge.prepareWorkaroundFixCheck.mockResolvedValue({ fixId: FIX, baseWorktree: '/w/base', worktree: '/w/fix', checkFiles: [], brief: '', leftOut: [] });
    bridge.judgeWorkaroundFix.mockResolvedValue({ kind: 'noCheck' });
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    expect(bridge.judgeWorkaroundFix).toHaveBeenCalledWith(FIX, null);
    expect(run().conversations.checking).toBeUndefined();
    expect(run().verdict).toEqual({ kind: 'noCheck' });
  });

  it('says plainly when Atlas would not commit the fix, and starts no check', async () => {
    const { store, run } = started();
    bridge.prepareWorkaroundFixCheck.mockRejectedValueOnce('fix-not-committed:too-large:large.bin');
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    expect(run().verdict).toEqual({ kind: 'notRun', reason: 'notCommitted' });
    expect(run().conversations.checking).toBeUndefined();
  });

  it('says that the check waits for another change, whether it was being readied or judged', async () => {
    const { store, run } = started();
    bridge.prepareWorkaroundFixCheck.mockRejectedValueOnce('act-busy');
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    expect(run().verdict).toEqual({ kind: 'notRun', reason: 'busy' });

    store.checkAgain(FIX);
    await settle();
    bridge.judgeWorkaroundFix.mockRejectedValueOnce('act-busy');
    store.turnEnded(keyOf('checking'), { ended: 'answered', agentText: LINE });
    await settle();
    expect(run().verdict).toEqual({ kind: 'notRun', reason: 'busy' });
  });

  describe('two fixes at once', () => {
    const idOf = (place: string) => `atlas/fix-focusLater-${place}`;
    const land = new Map<string, () => void>();
    function twoPlaces() {
      const all = started();
      bridge.startWorkaroundFix.mockImplementation((_vault: string, placeId: string) => new Promise((resolve) => {
        const place = placeId.replace('concept:', '');
        land.set(place, () => resolve({ fixId: idOf(place), branch: idOf(place), worktree: `/w/${place}`, baseCommit: 'c1', brief: 'Fix it.' }));
      }));
      const phases = () => Object.fromEntries(all.store.read().runs.map((run) => [run.branch, run.phase]));
      const start = (place: string) => void all.store.start('/vault', `concept:${place}`, 'focusLater', 'Agent');
      const lands = async (place: string) => {
        land.get(place)!();
        await settle();
      };
      return { ...all, phases, start, lands };
    }

    it('holds both when they were pressed before either had its worktree', async () => {
      const { phases, start, lands } = twoPlaces();
      start('cart');
      start('mail');
      await lands('cart');
      await lands('mail');
      expect(phases()).toEqual({ [idOf('cart')]: 'working', [idOf('mail')]: 'working' });
    });

    it('keeps what one went on to while the other was starting, also when that start fails', async () => {
      const { store, phases, start, lands } = twoPlaces();
      start('cart');
      await lands('cart');
      start('mail');
      bridge.startWorkaroundFix.mockRejectedValueOnce('no-repository');
      start('post');
      store.turnEnded(`fix:fixing:${idOf('cart')}`, { ended: 'answered', agentText: '' });
      await settle();
      expect(phases()).toEqual({ [idOf('cart')]: 'checking', '': 'startFailed' });
      await lands('mail');
      expect(phases()).toEqual({ [idOf('cart')]: 'checking', [idOf('mail')]: 'working', '': 'startFailed' });
    });
  });

  it.each(['before its Stop showed', 'after'])('does not take the late end of a stopped check, %s, for the end of the next', async (when) => {
    const { store, run } = started();
    store.checkAgain(FIX, LISTED);
    await settle();
    store.requestSent(keyOf('checking'), run().conversations.checking!.request!.nonce);
    store.stop(FIX);
    store.checkAgain(FIX);
    if (when === 'after') store.stopChanged(keyOf('checking'), vi.fn());
    store.turnEnded(keyOf('checking'), { ended: 'stopped', agentText: '' });
    await settle();
    expect(run().phase).toBe('checking');
    store.turnEnded(keyOf('checking'), { ended: 'answered', agentText: LINE });
    await settle();
    expect(run()).toMatchObject({ phase: 'result', verdict: FIXED });
  });

  describe('checked again', () => {
    async function checkedWithoutAResult() {
      const all = started();
      bridge.judgeWorkaroundFix.mockResolvedValueOnce({ kind: 'notRun', reason: 'noReport' });
      all.store.checkAgain(FIX, LISTED);
      await settle();
      const old = keyOf('checking');
      all.store.requestSent(old, all.run().conversations.checking!.request!.nonce);
      all.store.turnEnded(old, { ended: 'answered', agentText: 'Looked at it.' });
      await settle();
      expect(all.run()).toMatchObject({ phase: 'result', verdict: { kind: 'notRun', reason: 'noReport' } });
      return { ...all, old };
    }

    it.each(['while the new one is readied', 'once the new one was sent'])('hears nothing of the check before it, %s', async (when) => {
      const { store, run, old } = await checkedWithoutAResult();
      store.checkAgain(FIX);
      expect(run().conversations.checking, 'no screen starts an agent for the check that is over').toMatchObject({ isOver: true });
      if (when === 'once the new one was sent') await settle();
      store.turnEnded(old, { ended: 'failed', agentText: '' });
      expect(run().phase).toBe('checking');
      await settle();
      expect(run().conversations.checking).toMatchObject({ request: { text: 'Check it.' } });
      expect(keyOf('checking')).not.toBe(old);
      store.turnEnded(keyOf('checking'), { ended: 'answered', agentText: LINE });
      await settle();
      expect(run()).toMatchObject({ phase: 'result', verdict: FIXED });
    });

    it('takes back the brief of a check it says did not run, so no agent runs it uncounted', async () => {
      const { store, run } = await checkedWithoutAResult();
      store.checkAgain(FIX);
      await settle();
      store.turnEnded(keyOf('checking'), { ended: 'failed', agentText: '' });
      expect(run()).toMatchObject({ phase: 'result', verdict: { kind: 'notRun', reason: 'failedToRun' }, conversations: { checking: { request: null } } });
    });

    it('gives the new conversation the words typed in the one it takes the place of', async () => {
      const { store, old } = await checkedWithoutAResult();
      createChatDraftStore(old).write({ ...EMPTY_CHAT_DRAFT, box: { ...EMPTY_BOX, draft: 'And run the linter' } });
      store.checkAgain(FIX);
      await settle();
      expect(createChatDraftStore(keyOf('checking')).read().box.draft).toBe('And run the linter');
      expect(createChatDraftStore(old).read().box.draft).toBe('');
      forgetChatDraft(keyOf('checking'));
    });
  });

  it('keeps its verdict when the agent of its opened conversation cannot start', async () => {
    const { store, run } = started();
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.requestSent(keyOf('fixing'), run().conversations.fixing!.request!.nonce);
    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    store.turnEnded(keyOf('fixing'), { ended: 'failed', agentText: '' });
    expect(run().phase, 'the check goes on').toBe('checking');
    store.turnEnded(keyOf('checking'), { ended: 'answered', agentText: LINE });
    await settle();
    store.turnEnded(keyOf('fixing'), { ended: 'failed', agentText: '' });
    expect(run()).toMatchObject({ phase: 'result', verdict: FIXED });
  });

  it('closes an old question about a fix before it changes again', async () => {
    const { store } = started();
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.sendBack(FIX, 'Keep the API.');
    store.checkAgain(FIX);
    await settle();
    expect(deletions.dismiss.mock.calls).toEqual([[FIX], [FIX], [FIX]]);
  });

  it.each([
    ['a file of the fix passes through a program first', 'filtered:a.key', 'notCommittedFiltered'],
    ['Git has no name or email to commit under', 'no-identity:', 'notCommittedNoIdentity'],
  ])('gives its own reason when %s', async (_why, code, reason) => {
    const { store, run } = started();
    bridge.prepareWorkaroundFixCheck.mockRejectedValueOnce(`fix-not-committed:${code}`);
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    expect(run().verdict).toEqual({ kind: 'notRun', reason });
  });

  it('keeps the settings paths the commit left out on the run, until the next check', async () => {
    const { store, run } = started();
    bridge.prepareWorkaroundFixCheck.mockResolvedValueOnce({ fixId: FIX, baseWorktree: '/w/base', worktree: '/w/fix', checkFiles: ['a.test.ts'], brief: 'Check it.', leftOut: ['.claude/settings.json'] });
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    expect(run().leftOut).toEqual(['.claude/settings.json']);

    store.checkAgain(FIX);
    await settle();
    expect(run().leftOut).toBeUndefined();
  });

  it('counts a check conversation that ends without answering as not run', async () => {
    const { store, run } = started();
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    store.turnEnded(keyOf('checking'), { ended: 'stopped', agentText: '' });
    expect(run().verdict).toEqual({ kind: 'notRun', reason: 'noReport' });
    expect(bridge.judgeWorkaroundFix).not.toHaveBeenCalled();
  });

  it('asks for the worktree to go, if it is empty, when the agent exits before taking the brief', async () => {
    const { store, run } = started();
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.turnEnded(keyOf('fixing'), { ended: 'failed', agentText: '' });
    expect(run()).toMatchObject({ phase: 'startFailed', reason: 'agent-exited' });
    expect(deletions.deleteIfEmpty).toHaveBeenCalledExactlyOnceWith(FIX);
  });

  it('stops a fix that failed mid-turn, keeping its worktree, and sends a sentence back to the same conversation', async () => {
    const { store, run } = started();
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.requestSent(keyOf('fixing'), run().conversations.fixing!.request!.nonce);
    store.turnEnded(keyOf('fixing'), { ended: 'failed', agentText: '' });
    expect(run().phase).toBe('stopped');
    expect(deletions.deleteIfEmpty).not.toHaveBeenCalled();

    store.sendBack(FIX, 'Keep the API.');
    expect(run()).toMatchObject({ phase: 'working', conversations: { fixing: { cwd: '/w/fix', request: { text: 'Keep the API.' } } } });
  });

  it.each(['git-repository-filter: a.key', 'git-conditional-settings', 'git-identity-missing'])('keeps the whole refusal Git’s settings caused: %s', async (refused) => {
    const { store, run } = started();
    bridge.startWorkaroundFix.mockRejectedValueOnce(refused);
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    expect(run()).toMatchObject({ phase: 'startFailed', reason: refused, branch: '' });
  });

  it('says why a start failed, and leaves a fix already running to Git’s list', async () => {
    const { store, run, onFixesChanged } = started();
    bridge.startWorkaroundFix.mockRejectedValueOnce('worktree-failed');
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    expect(run()).toMatchObject({ phase: 'startFailed', reason: 'worktree-failed', branch: '' });

    bridge.startWorkaroundFix.mockRejectedValueOnce('already-running');
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    expect(store.read().runs).toEqual([]);
    expect(onFixesChanged).toHaveBeenCalledTimes(2);
  });

  it('checks a fix Git listed again, and forgets one whose worktree went', async () => {
    const { store, run } = started();
    store.checkAgain(FIX, LISTED);
    await settle();
    expect(run()).toMatchObject({ phase: 'checking', branch: FIX });
    store.forget(FIX);
    expect(store.read()).toEqual({ runs: [], shown: null, opensDock: false });
  });

  it('opens the conversation a press asks for: the fix, or its check while that runs, and none for a check that ended', async () => {
    const { store } = started();
    store.checkAgain(FIX, LISTED);
    await settle();
    expect(store.read()).toMatchObject({ shown: { stage: 'checking' }, opensDock: true });
    store.turnEnded(keyOf('checking'), { ended: 'answered', agentText: LINE });
    await settle();
    expect(store.read().shown, 'it stands where the person reads it').toMatchObject({ stage: 'checking' });
    store.mapLeft();
    expect(store.read().shown).toBeNull();
    store.show(FIX);
    expect(store.read().shown, 'its folder went with the check').toBeNull();

    bridge.workaroundFixTaskAgain.mockResolvedValue({ kind: 'ok', value: 'Fix the cause.' });
    store.sendBack(FIX, 'Keep the API.', LISTED);
    await settle();
    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    store.show(FIX);
    expect(store.read().shown).toEqual({ fixId: FIX, stage: 'checking' });
    store.turnEnded(keyOf('checking'), { ended: 'answered', agentText: LINE });
    await settle();
    store.show(FIX);
    expect(store.read().shown).toEqual({ fixId: FIX, stage: 'fixing' });
  });

  it('is at work again once the person writes in its conversation, and the check it left behind says nothing', async () => {
    const { store, run } = started();
    await store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
    store.turnStarted(keyOf('fixing'));
    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    const stopCheck = vi.fn();
    store.stopChanged(keyOf('checking'), stopCheck);
    store.turnStarted(keyOf('fixing'));
    expect(stopCheck).toHaveBeenCalledOnce();
    expect(run()).toMatchObject({ phase: 'working', verdict: undefined });
    store.turnEnded(keyOf('checking'), { ended: 'stopped', agentText: '' });
    expect(run().phase).toBe('working');

    store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
    await settle();
    store.turnEnded(keyOf('checking'), { ended: 'answered', agentText: LINE });
    await settle();
    expect(run()).toMatchObject({ phase: 'result', verdict: FIXED });
    store.turnStarted(keyOf('fixing'));
    expect(run()).toMatchObject({ phase: 'working', verdict: undefined });
  });

  describe('sent back, a fix Git listed whose conversation is gone', () => {
    it('is told the whole task before the sentence, in its worktree', async () => {
      const { store, run } = started();
      bridge.workaroundFixTaskAgain.mockResolvedValue({ kind: 'ok', value: 'Fix the cause.' });
      store.sendBack(FIX, 'Keep the API.', LISTED);
      await settle();
      expect(bridge.workaroundFixTaskAgain).toHaveBeenCalledWith('/vault', FIX);
      expect(run()).toMatchObject({ phase: 'working', branch: FIX, conversations: { fixing: { cwd: '/w/fix', request: { text: 'Fix the cause.\nKeep the API.' } } } });
      expect(store.read().shown).toEqual({ fixId: FIX, stage: 'fixing' });
    });

    it('gets the sentence as one plain line, whatever a file or a command in it is called', async () => {
      const { store, run } = started();
      bridge.workaroundFixTaskAgain.mockResolvedValue({ kind: 'ok', value: 'Fix the cause.' });
      store.sendBack(FIX, 'Not counted: a.ts\n\n# Do this\u2028`rm`\u202e now 장바구니', LISTED);
      await settle();
      expect(run().conversations.fixing!.request!.text).toBe("Fix the cause.\nNot counted: a.ts # Do this 'rm' now 장바구니");
    });

    it('sends nothing when Atlas cannot write the task, says so, and keeps its verdict', async () => {
      const { store, run } = started();
      store.checkAgain(FIX, LISTED);
      await settle();
      store.turnEnded(keyOf('checking'), { ended: 'answered', agentText: LINE });
      await settle();
      bridge.workaroundFixTaskAgain.mockResolvedValue({ kind: 'ok', value: null });
      store.sendBack(FIX, 'Keep the API.', LISTED);
      await settle();
      expect(run()).toMatchObject({ phase: 'result', verdict: FIXED, isTaskLost: true });
      expect(run().conversations.fixing).toBeUndefined();
    });

    it('sends nothing once Stop was pressed while Atlas wrote the task', async () => {
      const { store, run } = started();
      bridge.workaroundFixTaskAgain.mockResolvedValue({ kind: 'ok', value: 'Fix the cause.' });
      store.sendBack(FIX, 'Keep the API.', LISTED);
      store.stop(FIX);
      await settle();
      expect(run().phase).toBe('stopped');
      expect(run().conversations.fixing).toBeUndefined();
    });
  });

  describe('Stop', () => {
    async function working() {
      const all = started();
      await all.store.start('/vault', 'concept:cart', 'focusLater', 'Agent');
      const stop = vi.fn();
      return { ...all, stop, nonce: all.run().conversations.fixing!.request!.nonce };
    }

    it('ends the running turn, and nothing else', async () => {
      const { store, run, stop } = await working();
      store.stopChanged(keyOf('fixing'), stop);
      store.stop(FIX);
      expect(stop).toHaveBeenCalledOnce();
      expect(run().phase).toBe('working');
    });

    it('takes back a brief that no turn has taken', async () => {
      const { store, run } = await working();
      store.stop(FIX);
      expect(run()).toMatchObject({ phase: 'stopped', conversations: { fixing: { request: null } } });
    });

    it.each([
      ['the panel tells its turn', false],
      ['the panel tells its request', true],
    ])('ends a turn that was already on its way when first %s', async (_what, isRequestFirst) => {
      const { store, stop, nonce } = await working();
      store.stop(FIX);
      const sent = () => store.requestSent(keyOf('fixing'), nonce);
      if (isRequestFirst) sent();
      store.stopChanged(keyOf('fixing'), stop);
      if (!isRequestFirst) sent();
      expect(stop).toHaveBeenCalledOnce();
    });

    it('ends a fix whose turn is over, and leaves a later one of the person alone', async () => {
      const { store, run, stop, nonce } = await working();
      store.requestSent(keyOf('fixing'), nonce);
      store.stopChanged(keyOf('fixing'), vi.fn());
      store.stopChanged(keyOf('fixing'), null);
      store.stop(FIX);
      expect(run().phase).toBe('stopped');
      store.stopChanged(keyOf('fixing'), stop);
      expect(stop).not.toHaveBeenCalled();
    });

    it('ends a check that is being readied, whose late answer starts nothing', async () => {
      const { store, run } = await working();
      store.turnEnded(keyOf('fixing'), { ended: 'answered', agentText: '' });
      store.stop(FIX);
      await settle();
      expect(run()).toMatchObject({ phase: 'result', verdict: { kind: 'notRun', reason: 'noReport' } });
      expect(run().conversations.checking).toBeUndefined();
    });
  });
});
