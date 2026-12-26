import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { MORU_PLACE_KEY } from '../model/moru-preferences';
import type { MoruRequest, MoruTalk } from '../model/moru-talk';
import { Moru } from './Moru';
import { NO_PRESS_YET_MS } from './MoruRequestCard';

const RESTING: MoruTalk = {
  facts: { waiting: false, failedUnread: false, doneUnread: false, working: null },
  doing: { kind: 'any', concept: null }, stepKey: null, request: null, endedKey: null,
};
const asks = (read: MoruRequest['read'], command = 'ls docs'): MoruTalk => ({
  ...RESTING,
  facts: { ...RESTING.facts, waiting: true },
  request: { key: 's:1', ask: { kind: 'command', command, folder: '/work/launch' }, read },
});
const words = en.acpChat.permission;

function stand(talk: MoruTalk) {
  const heard = { onOpenTalk: vi.fn(), onSeeAll: vi.fn(), onShowConcept: vi.fn(), onAnswer: vi.fn(), onTakenOff: vi.fn() };
  render(
    <IntlProvider locale="en" messages={en}>
      <Moru spot={{ feet: { x: 300, y: 400 }, onRail: false }} size={64} talk={talk} justHidden={false} {...heard} />
    </IntlProvider>,
  );
  return { ...heard, him: screen.getByTestId('moru') };
}
const keptPlace = () => JSON.parse(localStorage.getItem(MORU_PLACE_KEY) ?? 'null') as unknown;

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  Element.prototype.setPointerCapture ??= () => {};
});
afterEach(() => vi.useRealTimers());

describe('his waiting card', () => {
  it('takes no press in its first half second, then the first answer', () => {
    const { onAnswer } = stand(asks('whole'));
    fireEvent.click(screen.getByText(words.allowOnce));
    expect(onAnswer).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(NO_PRESS_YET_MS));
    fireEvent.click(screen.getByText(words.allowOnce));
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith('s:1', 'allow_once');
  });

  it.each([['the app did not read whole', asks('notWhole')], ['with a character that draws as nothing', asks('whole', 'ls \u202e docs')]])('draws no Allow for a command %s', (_, talk) => {
    const { onSeeAll } = stand(talk);
    expect(screen.queryByText(words.allowOnce)).toBeNull();
    act(() => vi.advanceTimersByTime(NO_PRESS_YET_MS));
    fireEvent.click(screen.getByText(en.moru.ask.whole));
    expect(onSeeAll).toHaveBeenCalledOnce();
  });

  it('draws no Allow once larger letters no longer leave the command whole', () => {
    let resized = () => {};
    vi.stubGlobal('ResizeObserver', class { constructor(told: () => void) { resized = told; } observe() {} disconnect() {} });
    const height = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(0);
    stand(asks('whole'));
    expect(screen.getByText(words.allowOnce)).toBeTruthy();
    height.mockReturnValue(60);
    act(resized);
    expect(screen.queryByText(words.allowOnce)).toBeNull();
    height.mockRestore();
    vi.unstubAllGlobals();
  });

  it('leaves the focus where it is', () => {
    stand(asks('whole'));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('a hand on him', () => {
  const drag = (him: HTMLElement) => {
    fireEvent.pointerDown(him, { pointerId: 1, button: 0, clientX: 300, clientY: 380 });
    fireEvent.pointerMove(him, { pointerId: 1, clientX: 500, clientY: 300 });
  };

  it('keeps where he is dropped and opens nothing', () => {
    const { him, onOpenTalk } = stand(RESTING);
    drag(him);
    expect(screen.getByTestId('moru-ghost')).toBeTruthy();
    fireEvent.pointerUp(him, { pointerId: 1 });
    fireEvent.click(him);
    expect(keptPlace()).toMatchObject({ side: 'left', fromSide: 500 });
    expect(onOpenTalk).not.toHaveBeenCalled();
  });

  it('opens the talk on the press after a drag the system took away', () => {
    const { him, onOpenTalk } = stand(RESTING);
    drag(him);
    fireEvent.pointerCancel(him, { pointerId: 1 });
    fireEvent.click(him);
    expect(onOpenTalk).toHaveBeenCalledOnce();
  });

  it('gives him back on Escape', () => {
    const { him, onOpenTalk } = stand(RESTING);
    drag(him);
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.pointerUp(him, { pointerId: 1 });
    fireEvent.click(him);
    expect(keptPlace()).toBeNull();
    expect(onOpenTalk).not.toHaveBeenCalled();
  });

  it('moves him by the keyboard, from his menu', () => {
    const { him } = stand(RESTING);
    fireEvent.keyDown(him, { key: 'F10', shiftKey: true });
    fireEvent.click(screen.getByText(en.moru.menu.moveHim));
    fireEvent.keyDown(him, { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(him, { key: 'ArrowRight' });
    expect(keptPlace()).toBeNull();
    fireEvent.keyDown(him, { key: 'Enter' });
    expect(keptPlace()).toMatchObject({ fromSide: 372 });
  });

  it('opens the talk on a press, and is named by what he is doing', () => {
    const { him, onOpenTalk } = stand(RESTING);
    expect(him.getAttribute('aria-label')).toBe(en.moru.resting);
    fireEvent.click(him);
    expect(onOpenTalk).toHaveBeenCalledOnce();
  });
});
