import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { talkOffer } from '@/tests/helpers/talk-offer';
import type { AppTalk } from '@/widgets/agent-talk-panel';

import en from '../../../messages/en.json';

const piece = vi.hoisted(() => ({ asked: 0, fails: false, throws: false }));
vi.mock('@/i18n/workbench-catalog', () => ({
  loadLaterMessages: () => {
    piece.asked += 1;
    return piece.fails ? Promise.reject(new Error('gone')) : Promise.resolve();
  },
}));
vi.mock('@/shared/lib/scheduling/when-idle', () => ({ whenIdle: (run: () => void) => { run(); return () => {}; } }));
vi.mock('./TalkPiece', () => ({
  TalkPiece: ({ isOnShow }: { isOnShow: boolean }) => {
    if (piece.throws) throw new Error('not drawn');
    return <p hidden={!isOnShow}>the talk</p>;
  },
}));

const ERROR = en.topology.widgetError;
/** Loaded anew for each test: the piece is kept for good once it has come. */
async function openMap() {
  const [{ TalkFrame }, { createTalkScreens, TalkContext, useIsTalkPieceHere }, { IntlProvider }] = await Promise.all([
    import('./TalkFrame'), import('@/widgets/agent-talk-panel'), import('use-intl'),
  ]);
  const MapDoor = () => (useIsTalkPieceHere() ? null : <button type="button">Chat</button>);
  const screens = createTalkScreens();
  const talk = { folder: '/work', doors: {}, runtimes: {}, screens } as unknown as AppTalk;
  const show = (isPanelOpen: boolean) => act(async () => screens.show({ offer: talkOffer('/work', { isPanelOpen }), doors: talk.doors, runtimes: talk.runtimes }));
  render(
    <IntlProvider locale="en" messages={en}>
      <p>the page</p>
      <TalkContext.Provider value={talk}><MapDoor /><TalkFrame /></TalkContext.Provider>
    </IntlProvider>,
  );
  await show(false);
  return { screens, show, leave: () => act(async () => screens.leave()) };
}

beforeEach(() => {
  vi.resetModules();
  Object.assign(piece, { asked: 0, fails: false, throws: false });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it('keeps the screen’s own door while its code has not come, and asks for that again on the next arrival', async () => {
  piece.fails = true;
  const { show, leave } = await openMap();
  expect(piece.asked).toBe(1);
  expect(screen.queryByText(ERROR.panelTitle)).toBeNull();
  expect(screen.getByRole('button', { name: 'Chat' })).toBeTruthy();
  await leave();
  piece.fails = false;
  await show(false);
  expect(screen.getByText('the talk')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Chat' })).toBeNull();
});

it('says that it did not come to the press that waits for it, and asks again on the next press', async () => {
  piece.fails = true;
  const { show } = await openMap();
  await show(true);
  expect(screen.getByText(ERROR.panelTitle)).toBeTruthy();
  await show(false);
  expect(screen.queryByText(ERROR.panelTitle)).toBeNull();
  piece.fails = false;
  await show(true);
  expect(screen.getByText('the talk')).toBeTruthy();
});

it('keeps a fault in its own drawing to itself, and draws again on Try again', async () => {
  piece.throws = true;
  await openMap();
  expect(screen.getByText('the page')).toBeTruthy();
  expect(screen.getByText(ERROR.panelTitle)).toBeTruthy();
  piece.throws = false;
  fireEvent.click(screen.getByRole('button', { name: ERROR.retry }));
  expect(screen.getByText('the talk')).toBeTruthy();
});

it('stands on the way to the map until the map offers it a place, where it stood beside the screen pressed from', async () => {
  const { show, leave } = await openMap();
  const { beginMapNavigation, cancelMapNavigation } = await import('@/shared/lib/navigation/map-navigation-pending');
  const press = () => act(async () => void beginMapNavigation(() => {}, '/en/library/'));
  const isShown = () => !screen.getByText('the talk').hidden;
  await press();
  await leave();
  expect(isShown()).toBe(true);
  await show(false);
  await act(async () => cancelMapNavigation());
  expect(isShown()).toBe(true);

  await leave();
  expect(isShown()).toBe(false);
  await press();
  expect(isShown(), 'it came up beside a screen that has none').toBe(false);
  await act(async () => cancelMapNavigation());
});
