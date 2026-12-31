import { expect, it, vi } from 'vitest';

import { talkOffer } from '@/tests/helpers/talk-offer';

import { createTalkScreens, type TalkView } from './talk-screens';

const viewIn = (folder: string): TalkView => ({ offer: talkOffer(folder), doors: { talkPanelOpen: false } as TalkView['doors'], runtimes: {} as TalkView['runtimes'] });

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
  screens.show({ ...view, doors: { ...view.doors, talkPanelOpen: true } });
  expect(heard).toHaveBeenCalledTimes(2);
  screens.leave();
  screens.show(view);
  expect(screens.visits()).toBe(2);
});

it('keeps the kind of a press for the one movement it starts, and starts none behind another screen', () => {
  const screens = createTalkScreens();
  const toggle = vi.fn();
  const view = viewIn('/a');
  screens.press('flies');
  screens.show({ ...view, offer: { ...view.offer, toggle } });
  screens.press('flies');
  expect([screens.takePress(), screens.takePress()]).toEqual(['flies', 'cuts']);
  screens.leave();
  screens.press('turns');
  expect(toggle).toHaveBeenCalledOnce();
});

it('keeps how many presses had led in as the screen or its folder came, whatever a press did since', () => {
  const screens = createTalkScreens();
  const pressed = (folder: string, entries: number) => screens.show({ ...viewIn(folder), offer: talkOffer(folder, { entries }) });
  const kept: number[] = [];
  for (const [folder, entries] of [['/a', 0], ['/a', 1], ['/b', 1], ['/b', 2]] as const) {
    pressed(folder, entries);
    kept.push(screens.entriesOnArrival());
  }
  screens.leave();
  pressed('/b', 2);
  expect([...kept, screens.entriesOnArrival()]).toEqual([0, 0, 1, 1, 2]);
});

it('says how the panel stood as its screen came, whatever a press did since', () => {
  const screens = createTalkScreens();
  const view = viewIn('/a');
  const opened = { ...view, offer: { ...view.offer, isPanelOpen: true } };
  screens.show(view);
  screens.show(opened);
  expect(screens.wasOpenOnArrival()).toBe(false);
  screens.leave();
  screens.show(opened);
  expect(screens.wasOpenOnArrival()).toBe(true);
});
