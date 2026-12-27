import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import type { MoruRequest, MoruTalk } from '../model/moru-talk';
import { Moru } from './Moru';
import { NO_PRESS_YET_MS } from './MoruRequestCard';
import { CARD_STAYS_MS, HOVER_BRINGS_BACK_MS, REACH_MS } from './use-request-card';

let asked = 0;
const asks = (read: MoruRequest['read'] = 'whole', openedAt = asked): MoruTalk => ({
  facts: { waiting: true, failedUnread: false, doneUnread: false, working: null },
  doing: { kind: 'any', concept: null }, stepKey: null, ended: null,
  request: { key: 's:1', openedAt, ask: { kind: 'command', command: 'ls docs', folder: '/work', ownFolder: '/work' }, read },
});
const none = () => {};

function stand(talk: MoruTalk) {
  const drawn = (shown: MoruTalk) => (
    <IntlProvider locale="en" messages={en}>
      <input aria-label="page" />
      <Moru spot={{ feet: { x: 32, y: 636 }, size: 64 }} corner={{ right: 24, line: 106, place: 'map' }} talk={shown} justHidden={false} onOpenTalk={none} onSeeAll={none} onShowConcept={none} onAnswer={none} onTakenOff={none} />
    </IntlProvider>
  );
  const { rerender, unmount } = render(drawn(talk));
  return { him: screen.getByTestId('moru'), page: screen.getByLabelText('page'), show: (next: MoruTalk) => rerender(drawn(next)), unmount };
}
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** Once its fade is over too. */
const isUp = () => {
  wait(150);
  return screen.queryByTestId('moru-request') !== null;
};
const standsItsTime = () => wait(NO_PRESS_YET_MS + CARD_STAYS_MS);

beforeEach(() => {
  asked += 1;
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => vi.useRealTimers());

describe('his waiting card', () => {
  it('stands its time, then folds into him at the first press elsewhere, and he still shows that he waits', () => {
    const { him, page } = stand(asks());
    wait(NO_PRESS_YET_MS + CARD_STAYS_MS - 200);
    fireEvent.pointerDown(page);
    expect(isUp()).toBe(true);
    wait(50);
    fireEvent.pointerDown(page);
    expect(isUp()).toBe(false);
    expect(him.getAttribute('aria-label')).toBe(en.moru.mark.needsYou);
    expect(screen.getByTestId('moru-dot')).toBeTruthy();
  });

  it.each([
    ['a key', (page: HTMLElement) => fireEvent.keyDown(page, { key: 'a' })],
    ['a turn of the wheel', (page: HTMLElement) => fireEvent.wheel(page)],
  ])('folds at %s elsewhere, whose own work it leaves alone', (_, act) => {
    const { page } = stand(asks());
    standsItsTime();
    expect(act(page), 'the event was taken').toBe(true);
    expect(isUp()).toBe(false);
  });

  it('does not fold while the command is still read', () => {
    const { page, show } = stand(asks('reading'));
    wait(10_000);
    fireEvent.pointerDown(page);
    expect(isUp()).toBe(true);
    show(asks('whole'));
    fireEvent.pointerDown(page);
    expect(isUp()).toBe(true);
    standsItsTime();
    fireEvent.pointerDown(page);
    expect(isUp()).toBe(false);
  });

  it('is held by the focus inside it', () => {
    const { page } = stand(asks());
    standsItsTime();
    act(() => screen.getByText(en.agentTalk.permission.reject).focus());
    fireEvent.wheel(page);
    expect(isUp()).toBe(true);
  });

  it('comes back under a pointer that stays on him, and folds once it has left him and the card', () => {
    const { him, page } = stand(asks());
    standsItsTime();
    fireEvent.pointerDown(page);
    expect(isUp()).toBe(false);
    fireEvent.pointerEnter(him);
    wait(HOVER_BRINGS_BACK_MS - 10);
    expect(screen.queryByTestId('moru-request')).toBeNull();
    wait(10);
    expect(isUp()).toBe(true);
    fireEvent.pointerLeave(him);
    fireEvent.pointerEnter(screen.getByTestId('moru-request').querySelector('code')!);
    wait(REACH_MS * 2);
    expect(isUp()).toBe(true);
    fireEvent.pointerLeave(screen.getByTestId('moru-request').querySelector('code')!, { relatedTarget: page });
    wait(REACH_MS);
    expect(isUp()).toBe(false);
  });

  it('comes back at once to the Tab key, answer first, and Escape puts it away with the focus on him', () => {
    const { him, page } = stand(asks());
    standsItsTime();
    fireEvent.pointerDown(page);
    expect(isUp()).toBe(false);
    act(() => him.focus());
    wait(1_000);
    expect(isUp(), 'focus nobody moved there brought it back').toBe(false);
    fireEvent.keyUp(him, { key: 'Tab' });
    expect(isUp()).toBe(true);
    const buttons = [...screen.getByTestId('moru-request').querySelectorAll('button')];
    expect(buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual([en.agentTalk.permission.reject, en.agentTalk.permission.allowOnce, en.moru.ask.putAway]);
    act(() => buttons[0]!.focus());
    wait(1_000);
    fireEvent.keyDown(buttons[0]!, { key: 'Escape' });
    expect(document.activeElement).toBe(him);
    wait(1_000);
    expect(isUp()).toBe(false);
  });

  it('does not come back by itself when he does, and a new request does', () => {
    const first = stand(asks());
    standsItsTime();
    first.unmount();
    const { show } = stand(asks());
    expect(isUp()).toBe(false);
    show(asks('whole', -1));
    expect(isUp()).toBe(true);
  });
});
