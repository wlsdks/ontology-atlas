import { expect, it } from 'vitest';

import { EMPTY_BOX, seatRequest, writeIn, type MessageBox } from '@/shared/lib/agent-chat/message-box';
import { reportChatDraftPresence, type ChatDraftPresence } from './chat-draft-presence';

const CHECK = { lead: 'Check the gap.', detail: 'Scope:\nrefunds', full: 'Check the gap.\n\nScope:\nrefunds' };

/** What stands beside the box after each of these, one after another. */
function after(...boxes: MessageBox[]) {
  let presence: ChatDraftPresence = null;
  for (const box of boxes) {
    reportChatDraftPresence({ read: () => ({ box, prefillNonce: null }) }, 'folder,1', (update) => { presence = update(presence); }, box.draft !== '');
  }
  return presence!;
}

it('ends with the request it names, also when the person’s own words then come back', () => {
  const asked = seatRequest({ ...EMPTY_BOX, draft: 'half of my own' }, CHECK);
  expect(after(asked).retired).toBe(false);
  expect(after(asked, writeIn(asked, `${CHECK.lead} Briefly.`)).retired).toBe(false);
  expect(after(asked, writeIn(asked, '')).retired).toBe(true);
});

it('stands while words are typed without a request, until they went', () => {
  const typed = { ...EMPTY_BOX, draft: 'And the next one?' };
  expect(after(EMPTY_BOX, typed).retired).toBe(false);
  expect(after(typed, EMPTY_BOX).retired).toBe(true);
});
