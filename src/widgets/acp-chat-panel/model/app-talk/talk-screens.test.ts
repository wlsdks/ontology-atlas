import { expect, it, vi } from 'vitest';

import { talkOffer } from '@/tests/helpers/talk-offer';

import { createTalkScreens, type TalkView } from './talk-screens';

const viewIn = (folder: string): TalkView => ({ offer: talkOffer(folder), doors: { acpChatOpen: false } as TalkView['doors'], runtimes: {} as TalkView['runtimes'] });

it('leaves the last offer for the talk behind another screen, and lets it go with its folder', () => {
  const screens = createTalkScreens();
  const view = viewIn('/a');
  screens.show(view);
  screens.leave();
  expect([screens.read(), screens.isOnShow()]).toEqual([view, false]);
  screens.opened('/a');
  expect(screens.read()).toBe(view);
  screens.opened('/b');
  expect(screens.read()).toBeNull();
});

it('tells nobody of an offer that says the same, and counts each arrival', () => {
  const screens = createTalkScreens();
  const heard = vi.fn();
  screens.subscribe(heard);
  const view = viewIn('/a');
  screens.show(view);
  screens.show({ ...view, offer: { ...view.offer } });
  expect(heard).toHaveBeenCalledOnce();
  screens.show({ ...view, doors: { ...view.doors, acpChatOpen: true } });
  expect(heard).toHaveBeenCalledTimes(2);
  screens.leave();
  screens.show(view);
  expect(screens.visits()).toBe(2);
});
