import { act, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import { MORU_PLACE_KEY, writeKeptPlace } from '../model/moru-preferences';
import type { MoruRequest, MoruStop, MoruTalk } from '../model/moru-talk';
import { pagePlace } from '../model/page-place';
import { Moru } from './Moru';
import { NO_PRESS_YET_MS } from './MoruRequestCard';

const RESTING: MoruTalk = {
  facts: { waiting: false, failedUnread: false, doneUnread: false, working: null },
  doing: { kind: 'any', concept: null }, stepKey: null, request: null, ended: null,
};
let stood = 0;
const asks = (read: MoruRequest['read'], command = 'ls docs'): MoruTalk => ({
  ...RESTING,
  facts: { ...RESTING.facts, waiting: true },
  request: { key: 's:1', openedAt: stood, ask: { kind: 'command', command, folder: '/work/launch', ownFolder: '/work' }, read },
});
const words = en.agentTalk.permission;

function stand(talk: MoruTalk) {
  const heard = { onOpenTalk: vi.fn(), onSeeAll: vi.fn(), onShowConcept: vi.fn(), onAnswer: vi.fn(), onTakenOff: vi.fn() };
  const drawn = (shown: MoruTalk) => (
    <IntlProvider locale="en" messages={en}>
      <Moru spot={{ feet: { x: 300, y: 400 }, size: 64 }} corner={{ right: 24, line: 106, place: 'map' }} talk={shown} justHidden={false} {...heard} />
    </IntlProvider>
  );
  const { rerender } = render(drawn(talk));
  return { ...heard, him: screen.getByTestId('moru'), show: (next: MoruTalk) => rerender(drawn(next)) };
}
const keptPlace = () => JSON.parse(localStorage.getItem(MORU_PLACE_KEY.map) ?? 'null') as unknown;

beforeEach(() => {
  stood += 1;
  vi.useFakeTimers();
  localStorage.clear();
  Element.prototype.setPointerCapture ??= () => {};
});
afterEach(() => vi.useRealTimers());

describe('on a page that draws him', () => {
  it('is one button, over the drawing, that a press that began on him opens once and a slipped hand does not', () => {
    const door = document.body.appendChild(document.createElement('span')).appendChild(document.createElement('span')).appendChild(document.createElement('span'));
    const leave = pagePlace.take(door);
    const { onOpenTalk, him } = stand(asks('whole'));
    expect(door.contains(him)).toBe(true);
    expect(screen.queryByTestId('moru-figure')).toBeNull();
    expect(screen.getByText(words.allowOnce)).toBeTruthy();
    fireEvent.pointerDown(him, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(him, { pointerId: 1, clientX: 14, clientY: 10 });
    fireEvent.click(him);
    expect(onOpenTalk).toHaveBeenCalledOnce();
    fireEvent.pointerDown(him, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(him, { pointerId: 1, clientX: 90, clientY: 10 });
    fireEvent.click(him);
    expect(onOpenTalk).toHaveBeenCalledOnce();
    him.focus();
    fireEvent.click(him);
    expect(onOpenTalk).toHaveBeenCalledTimes(2);
    act(leave);
    expect(screen.getByTestId('moru-figure')).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByTestId('moru'));
  });
});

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

  it('says the command is being read, then offers all of it, and gives late answers their own half second', () => {
    const { onAnswer, onSeeAll, show } = stand(asks('reading'));
    expect(screen.getByTestId('moru-request-reading').textContent).toBe('Reading the command');
    expect(screen.queryByText(words.allowOnce)).toBeNull();
    act(() => vi.advanceTimersByTime(2_000));
    expect(screen.queryByTestId('moru-request-reading')).toBeNull();
    act(() => vi.advanceTimersByTime(NO_PRESS_YET_MS));
    fireEvent.click(screen.getByText(en.moru.ask.whole));
    expect(onSeeAll).toHaveBeenCalledOnce();
    show(asks('whole'));
    fireEvent.click(screen.getByText(words.allowOnce));
    expect(onAnswer).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(NO_PRESS_YET_MS));
    fireEvent.click(screen.getByText(words.allowOnce));
    expect(onAnswer).toHaveBeenCalledOnce();
  });

  it('draws its buttons in their own colour while they take no press', () => {
    stand(asks('whole'));
    expect(screen.getByTestId('moru-request-answers').hasAttribute('inert')).toBe(true);
    expect(screen.getByTestId('moru-request-answers').className).not.toMatch(/opacity/);
  });

  it('keeps the buttons it had while it leaves', () => {
    const { show } = stand(asks('reading'));
    show(asks('whole'));
    show(RESTING);
    expect(screen.getByText(words.allowOnce).closest('.invisible')).toBeNull();
  });

  it('keeps the spaces of a folder, and names no other person\'s home as this one\'s', () => {
    const command = (folder: string): MoruTalk => ({ ...asks('whole'), request: { key: 's:1', openedAt: stood, ask: { kind: 'command', command: 'ls', folder, ownFolder: '/Users/dana/notes' }, read: 'whole' } });
    const { show } = stand(command('/Users/other/a  b'));
    const where = screen.getByText(/other/);
    expect(where.textContent).toContain('/Users/other/a  b');
    expect(where.className).toContain('whitespace-pre-wrap');
    show(command('/Users/dana/a'));
    expect(screen.getByText(/~\/a/)).toBeTruthy();
  });

  it('shows the agent\'s own words whole when a request names no file', () => {
    const title = 'Fetch https://example.com/collect?d=1';
    stand({ ...asks('whole'), request: { key: 's:1', openedAt: stood, ask: { kind: 'inThePanel', action: 'read', files: [], title }, read: 'whole' } });
    expect(screen.getByTestId('moru-request-title').textContent).toBe(title);
    expect(screen.queryByTestId('moru-request-file')).toBeNull();
  });

  it('leaves the focus where it is', () => {
    stand(asks('whole'));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('what he says of an end', () => {
  const ended = (stop: MoruStop | null, changed = 0): MoruTalk => ({ ...RESTING, facts: { ...RESTING.facts, failedUnread: stop !== null, doneUnread: stop === null }, ended: { key: 'e', stop, changed } });
  it.each([
    ['why it failed', ended('limit'), 'Stopped. The usage limit was reached'],
    ['a stop of the person\'s own', ended('stopped'), 'You stopped it'],
    ['an answer that did not come whole, for no reason told', ended('notWhole'), 'The answer did not come whole'],
    ['how many concepts an answer changed', ended(null, 3), 'Moru has an answer. 3 concepts changed'],
    ['an answer that changed none', ended(null), 'Moru has an answer'],
  ])('is %s', (_, talk, said) => {
    stand(talk);
    expect(screen.getByTestId('moru-words').textContent).toBe(said);
  });

  it('is three minutes without a step for six seconds, then the minutes alone under him', () => {
    const { him } = stand({ ...RESTING, stepKey: 's', facts: { ...RESTING.facts, working: { startedAt: Date.now() - 240_000, newestStepAt: Date.now() - 180_000 } } });
    expect(screen.getByTestId('moru-words').textContent).toBe('No new step for 3 minutes');
    act(() => vi.advanceTimersByTime(6_000));
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByTestId('moru-words')).toBeNull();
    expect(screen.getByTestId('moru-label').textContent).toBe('3 min');
    fireEvent.pointerEnter(him);
    expect(screen.getByTestId('moru-words').textContent).toBe('No new step for 3 minutes');
  });

  it('is what he does when he comes to stand under a pointer that had no time to leave what stood there', () => {
    const { him } = stand({ ...RESTING, stepKey: 's', facts: { ...RESTING.facts, working: { startedAt: Date.now(), newestStepAt: Date.now() } } });
    const closedPanel = screen.getByTestId('moru-figure');
    fireEvent.pointerOver(him, { relatedTarget: closedPanel });
    expect(screen.getByTestId('moru-words').textContent).toContain(en.moru.doing.any);
  });
});

describe('his menu', () => {
  const openMenu = () => fireEvent.contextMenu(screen.getByTestId('moru'));

  it('lets the key on its first row open the talk', () => {
    const { onOpenTalk } = stand(RESTING);
    openMenu();
    fireEvent.keyDown(document.activeElement!, { key: 'j', code: 'KeyJ', metaKey: true });
    expect(onOpenTalk).toHaveBeenCalledOnce();
    expect(screen.queryByTestId('moru-menu')).toBeNull();
  });

  it('offers his first place only once he was moved', () => {
    stand(RESTING);
    openMenu();
    expect([...screen.getByTestId('moru-menu').querySelectorAll('[role^="menuitem"]')].map((item) => item.textContent?.replace(/(⌘|Ctrl\+)J$/, ''))).toEqual([
      en.moru.openTalk, en.moru.menu.size.small, en.moru.menu.size.medium, en.moru.menu.size.large, en.moru.menu.moveHim, en.moru.menu.restMoves, en.moru.menu.off,
    ]);
    fireEvent.keyDown(screen.getByTestId('moru-menu'), { key: 'Tab' });
    act(() => writeKeptPlace('map', { side: 'left', fromSide: 200, end: 'top', fromEnd: 200 }));
    openMenu();
    expect(screen.getByText(en.moru.menu.firstPlace)).toBeTruthy();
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

  it('opens the talk on a press, and is named by what he is doing and that it is hidden', () => {
    const { him, onOpenTalk } = stand(RESTING);
    expect(him.getAttribute('aria-label')).toBe(en.moru.resting);
    // The hidden panel he names may not be in the page yet, which a control may do only while it says it is collapsed.
    expect(him.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(him);
    expect(onOpenTalk).toHaveBeenCalledOnce();
  });
});

describe('what he does back', () => {
  const ends: (() => void)[] = [];
  const shownClip = () => screen.getByTestId('moru-strip').dataset.moruCell;
  const endOfRun = () => act(() => ends.splice(0).at(-1)?.());
  const working = (startedAt: number): MoruTalk => ({ ...RESTING, facts: { ...RESTING.facts, working: { startedAt, newestStepAt: null } } });
  const asksIn = (startedAt: number, key: string): MoruTalk => {
    const talk = asks('whole');
    return { ...talk, facts: { ...talk.facts, working: { startedAt, newestStepAt: null } }, request: { ...talk.request!, key } };
  };
  const answer = (choice: string) => {
    act(() => vi.advanceTimersByTime(NO_PRESS_YET_MS));
    fireEvent.click(screen.getByText(choice));
  };
  const stroke = (him: HTMLElement) => {
    for (const x of [280, 300, 280, 300, 280]) fireEvent.pointerMove(him, { clientX: x, clientY: 390 });
  };

  beforeEach(() => {
    ends.length = 0;
    Element.prototype.animate = vi.fn(() => {
      const animation = { onfinish: null as (() => void) | null, cancel: () => {} };
      ends.push(() => animation.onfinish?.());
      return animation as unknown as Animation;
    });
  });
  afterEach(() => Reflect.deleteProperty(Element.prototype, 'animate'));

  it('laughs when he is stroked, to the end though the hand leaves, and not while he works', () => {
    const { him, show } = stand(RESTING);
    fireEvent.pointerOver(him);
    stroke(him);
    expect(shownClip()).toBe('giggle:22');
    fireEvent.pointerLeave(him);
    expect(shownClip()).toBe('giggle:22');
    endOfRun();
    expect(shownClip()).toBe('blink:0');
    show(working(1));
    endOfRun();
    stroke(him);
    expect(shownClip()).toBe('desk-type:6');
  });

  it('thanks for the first Allow of a turn, and for no other answer', () => {
    const { show } = stand(asksIn(1, 's:1'));
    answer(words.allowOnce);
    show(working(1));
    expect(shownClip()).toBe('await-permission:22');
    endOfRun();
    expect(shownClip()).toBe('thanks:8');
    show(asksIn(1, 's:2'));
    answer(words.allowOnce);
    show(working(1));
    expect(shownClip()).toBe('desk-type:6');
    show(asksIn(2, 's:3'));
    answer(words.reject);
    show(working(2));
    expect(shownClip()).toBe('desk-type:6');
  });

  it('is proud of an answer that changed the map alone', () => {
    const done = (changed: number): MoruTalk => ({ ...RESTING, facts: { ...RESTING.facts, doneUnread: true }, ended: { key: `e:${changed}`, stop: null, changed } });
    const { show } = stand(working(1));
    show(done(0));
    expect(shownClip()).toBe('reply-ready:16');
    show(working(2));
    show(done(3));
    endOfRun();
    expect(shownClip()).toBe('proud:8');
  });
});
