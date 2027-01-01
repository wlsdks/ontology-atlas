// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { endingLosesWords } from '@/shared/lib/navigation/unsaved-text';
import { createChatDraftStore, EMPTY_CHAT_DRAFT, folderDock, forgetChatDraft, moveFolderDraft, type ChatDraft } from './chat-drafts';
import { EMPTY_BOX, seatRequest, writeIn } from './message-box';

const SHOP = 'map:/work/shop';
const PAPER = 'map:/work/paper';
const typed = (draft: string): ChatDraft => ({ box: { ...EMPTY_BOX, draft }, prefillNonce: null });
const ordinary = typed('Explain the checkout flow before changing it.');

describe('the unsent words of a chat dock', () => {
  afterEach(() => [SHOP, PAPER].forEach(forgetChatDraft));

  it('restores them after the dock remounts, or its folder was closed and opened again', () => {
    createChatDraftStore(SHOP).write(ordinary);
    expect(createChatDraftStore(SHOP).read()).toEqual(ordinary);
    expect(endingLosesWords(), 'kept on this computer, so quitting asks nothing').toBe(false);
  });

  it('keeps the words of each folder apart', () => {
    const shop = createChatDraftStore(SHOP);
    const paper = createChatDraftStore(PAPER);
    shop.write(ordinary);
    expect(createChatDraftStore(PAPER).read()).toEqual(EMPTY_CHAT_DRAFT);
    paper.write(typed('Another folder'));
    paper.write(typed(''));
    expect(createChatDraftStore(SHOP).read()).toEqual(ordinary);
  });

  it('clearing or sending an ordinary draft clears its recovery', () => {
    const store = createChatDraftStore(SHOP);
    store.write(ordinary);
    store.write(typed(''));
    expect(createChatDraftStore(SHOP).read()).toEqual(EMPTY_CHAT_DRAFT);
    expect(endingLosesWords()).toBe(false);
  });

  it('keeps the person’s words of a prepared request, which itself ends with its originating review', () => {
    const lead = 'Investigate this source snapshot.';
    const request = { lead, detail: 'Scope:\nevidence', full: `${lead}\n\nScope:\nevidence` };
    const store = createChatDraftStore(SHOP);
    const prepared = { box: seatRequest(ordinary.box, request), prefillNonce: 7 };
    store.write(prepared);
    expect(store.read()).toEqual(prepared);
    expect(createChatDraftStore(SHOP).read()).toEqual(ordinary);
    store.write({ ...prepared, box: writeIn(seatRequest(EMPTY_BOX, request), `${lead} And name its test.`) });
    expect(createChatDraftStore(SHOP).read()).toEqual(typed('And name its test.'));
    expect(endingLosesWords()).toBe(false);
    store.write({ ...prepared, box: seatRequest(EMPTY_BOX, request) });
    expect(createChatDraftStore(SHOP).read()).toEqual(EMPTY_CHAT_DRAFT);
    expect(endingLosesWords(), 'the app’s own sentence is no loss').toBe(false);
  });

  it('keeps what the person types after a prepared request was sent', () => {
    createChatDraftStore(SHOP).write({ ...ordinary, prefillNonce: 7 });
    expect(createChatDraftStore(SHOP).read()).toEqual(ordinary);
  });

  it('takes the words of a project along to the folder of its first map, and back where that did not open', () => {
    const MAP = folderDock('/work/shop/atlas');
    createChatDraftStore(SHOP).write(ordinary);
    const back = moveFolderDraft('/work/shop', '/work/shop/atlas');
    expect([createChatDraftStore(SHOP).read(), createChatDraftStore(MAP).read()]).toEqual([EMPTY_CHAT_DRAFT, ordinary].map(({ box }) => ({ box, prefillNonce: null })));
    back();
    expect(createChatDraftStore(SHOP).read().box).toEqual(ordinary.box);
    createChatDraftStore(MAP).write(typed('Words of the map'));
    moveFolderDraft('/work/shop', '/work/shop/atlas');
    expect(createChatDraftStore(MAP).read(), 'never over words that stand there').toEqual(typed('Words of the map'));
    forgetChatDraft(MAP);
  });

  it('has quitting ask about the words of a conversation the next run does not have', () => {
    const fix = createChatDraftStore('fix:checking:a:1');
    fix.write(ordinary);
    expect(endingLosesWords()).toBe(true);
    expect(localStorage).toHaveLength(0);
    forgetChatDraft('fix:checking:a:1');
    expect(endingLosesWords()).toBe(false);
  });

  it('keeps nothing without an open folder, nor of a conversation that is gone', () => {
    createChatDraftStore(null).write(ordinary);
    expect(createChatDraftStore(null).read()).toEqual(EMPTY_CHAT_DRAFT);
    createChatDraftStore(SHOP).write(ordinary);
    forgetChatDraft(SHOP);
    expect(createChatDraftStore(SHOP).read()).toEqual(EMPTY_CHAT_DRAFT);
    expect(endingLosesWords()).toBe(false);
  });

  it('keeps a request nobody could answer past its screen, whole, until it is sent or removed', () => {
    const request = { lead: 'Correct the description.', detail: null, full: 'Correct the description.', isKept: true };
    const box = seatRequest(ordinary.box, request);
    createChatDraftStore(SHOP).write({ box, prefillNonce: 7 });
    expect(createChatDraftStore(SHOP).read()).toEqual({ box, prefillNonce: null });
    expect(endingLosesWords()).toBe(true);
    createChatDraftStore(SHOP).write({ box: writeIn(box, ''), prefillNonce: 7 });
    expect(createChatDraftStore(SHOP).read().box).toMatchObject({ draft: ordinary.box.draft, request: null });
  });
});
