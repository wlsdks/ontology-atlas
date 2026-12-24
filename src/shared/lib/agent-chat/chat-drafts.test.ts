import { afterEach, describe, expect, it } from 'vitest';
import { endingLosesWords } from '@/shared/lib/navigation/unsaved-text';
import { createChatDraftStore, forgetChatDraft } from './chat-drafts';

const SHOP = 'map:/work/shop';
const PAPER = 'map:/work/paper';
const ordinary = { text: 'Explain the checkout flow before changing it.', prefillNonce: null };

describe('the unsent words of a chat dock', () => {
  afterEach(() => [SHOP, PAPER].forEach(forgetChatDraft));

  it('restores them after the dock remounts, or its folder was closed and opened again', () => {
    createChatDraftStore(SHOP).write(ordinary);
    expect(createChatDraftStore(SHOP).read()).toEqual(ordinary);
    expect(endingLosesWords(), 'kept for the run, so quitting asks').toBe(true);
  });

  it('keeps the words of each folder apart, and quitting asks while any has some', () => {
    const shop = createChatDraftStore(SHOP);
    const paper = createChatDraftStore(PAPER);
    shop.write(ordinary);
    expect(createChatDraftStore(PAPER).read().text).toBe('');
    paper.write({ text: 'Another folder', prefillNonce: null });
    paper.write({ text: '', prefillNonce: null });
    expect(createChatDraftStore(SHOP).read()).toEqual(ordinary);
    expect(endingLosesWords()).toBe(true);
  });

  it('clearing or sending an ordinary draft clears its recovery', () => {
    const store = createChatDraftStore(SHOP);
    store.write(ordinary);
    store.write({ text: '', prefillNonce: null });
    expect(createChatDraftStore(SHOP).read().text).toBe('');
    expect(endingLosesWords()).toBe(false);
  });

  it('keeps prepared requests local to their originating review context', () => {
    const store = createChatDraftStore(SHOP);
    store.write(ordinary);
    const prepared = { text: 'Investigate this source snapshot.\n\nScope:\nevidence', prefillNonce: 7 };
    store.write(prepared);
    expect(store.read()).toEqual(prepared);
    expect(createChatDraftStore(SHOP).read()).toEqual({ text: '', prefillNonce: null });
  });

  it('keeps nothing without an open folder, nor of a conversation that is gone', () => {
    createChatDraftStore(null).write(ordinary);
    expect(createChatDraftStore(null).read().text).toBe('');
    createChatDraftStore(SHOP).write(ordinary);
    forgetChatDraft(SHOP);
    expect(createChatDraftStore(SHOP).read().text).toBe('');
    expect(endingLosesWords()).toBe(false);
  });
});
