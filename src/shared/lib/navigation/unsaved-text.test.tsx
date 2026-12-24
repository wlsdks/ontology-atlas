import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { writeArrivalMemory } from './route-arrival-memory-store';
import { answerAskedClose, askedClose, askedEnding, closeKeepingUnsavedText, dropUnsavedText, endingLosesWords, endAsking, hasUnsavedText, leaveUnsavedText, moveDropsUnsavedText, useTypedDraft, useUnsavedText } from './unsaved-text';

const REPLACED_BY = ['slug'];
const at = (pathname: string, search: object = {}) => ({ pathname, search });

function Form({ unsaved, replacedBy, letGo }: { unsaved: boolean; replacedBy?: string[]; letGo?: () => void }) {
  const saved = useUnsavedText(unsaved, replacedBy, { letGo });
  return <button type="button" onClick={saved}>Saved</button>;
}

afterEach(cleanup);

describe('unsaved text on screen', () => {
  it('is held while a form has some, and no longer once it is emptied or gone', () => {
    const { rerender, unmount } = render(<Form unsaved={false} />);
    expect(hasUnsavedText()).toBe(false);
    rerender(<Form unsaved />);
    expect(hasUnsavedText()).toBe(true);
    rerender(<Form unsaved={false} />);
    expect(hasUnsavedText()).toBe(false);
    rerender(<Form unsaved />);
    unmount();
    expect(hasUnsavedText()).toBe(false);
  });

  it('is dropped by another path or a query that names another form, not by the rest of the address', () => {
    render(<Form unsaved replacedBy={REPLACED_BY} />);
    expect(moveDropsUnsavedText(at('/en/a/'), at('/en/b/'))).toBe(true);
    expect(moveDropsUnsavedText(at('/en/a/', { slug: 'x' }), at('/en/a/', { slug: 'y' }))).toBe(true);
    expect(moveDropsUnsavedText(at('/en/a/', { slug: 'x' }), at('/en/a', { slug: 'x', tab: 'y' }))).toBe(false);
  });

  it('is let go at once by a save or a choice to leave, before the form draws again', () => {
    const { rerender } = render(<Form unsaved />);
    fireEvent.click(screen.getByText('Saved'));
    expect(hasUnsavedText()).toBe(false);
    rerender(<Form unsaved={false} />);
    rerender(<Form unsaved />);
    expect(hasUnsavedText()).toBe(true);
    act(() => dropUnsavedText());
    expect(moveDropsUnsavedText(at('/en/a/'), at('/en/b/'))).toBe(false);
  });
});

describe('unsaved text that is stored', () => {
  it('is asked about on leaving, which drops the stored copy, and outlives the end of the app', () => {
    const letGo = vi.fn();
    render(<Form unsaved letGo={letGo} />);
    expect(hasUnsavedText()).toBe(true);
    expect(endingLosesWords()).toBe(false);
    const leave = vi.fn();
    act(() => closeKeepingUnsavedText(leave));
    act(() => answerAskedClose(false));
    expect(letGo).not.toHaveBeenCalled();
    act(() => closeKeepingUnsavedText(leave));
    act(() => answerAskedClose(true));
    expect(letGo).toHaveBeenCalledTimes(1);
    expect(leave).toHaveBeenCalledTimes(1);
  });
});

describe('closing a surface that is no move of the router', () => {
  it('closes at once with nothing unsaved', () => {
    const close = vi.fn();
    act(() => closeKeepingUnsavedText(close));
    expect(close).toHaveBeenCalledTimes(1);
    expect(askedClose()).toBeNull();
  });

  it('waits for the answer while text is unsaved: staying keeps both, leaving drops the text and closes', () => {
    const close = vi.fn();
    render(<Form unsaved />);
    act(() => closeKeepingUnsavedText(close));
    expect(askedClose()).not.toBeNull();
    act(() => answerAskedClose(false));
    expect(close).not.toHaveBeenCalled();
    expect(hasUnsavedText()).toBe(true);
    act(() => closeKeepingUnsavedText(close));
    act(() => answerAskedClose(true));
    expect(close).toHaveBeenCalledTimes(1);
    expect(hasUnsavedText()).toBe(false);
  });

  it('answers what replaces every screen: at once with nothing unsaved, no when the person stays, yes when they leave', async () => {
    await expect(leaveUnsavedText()).resolves.toBe(true);
    render(<Form unsaved />);
    const first = leaveUnsavedText();
    const second = leaveUnsavedText();
    await expect(first, 'a later question takes its place').resolves.toBe(false);
    act(() => answerAskedClose(false));
    await expect(second).resolves.toBe(false);
    const third = leaveUnsavedText();
    act(() => answerAskedClose(true));
    await expect(third).resolves.toBe(true);
    expect(hasUnsavedText()).toBe(false);
  });
});

describe('ending the app', () => {
  it('ends at once with nothing typed, and asks while words are kept only for the run', () => {
    const end = vi.fn();
    endAsking('quit', end);
    expect(end).toHaveBeenCalledTimes(1);

    writeArrivalMemory('place', 'Half a thought', true);
    expect(moveDropsUnsavedText(at('/en/a/'), at('/en/b/')), 'a move keeps them, so it does not ask').toBe(false);
    const stay = vi.fn();
    endAsking('quit', end, stay);
    expect(askedEnding()).toBe('quit');
    expect(end).toHaveBeenCalledTimes(1);
    answerAskedClose(false);
    expect(stay).toHaveBeenCalledTimes(1);

    writeArrivalMemory('place', '');
    expect(endingLosesWords()).toBe(false);
  });

  it('asks about a form on screen too, and an end that fails has dropped nothing', () => {
    render(<Form unsaved />);
    const end = vi.fn();
    act(() => endAsking('restart', end));
    act(() => answerAskedClose(true));
    expect(end).toHaveBeenCalledTimes(1);
    expect(hasUnsavedText()).toBe(true);
  });

  it('counts a chat message once the person typed in it, not a sentence the app seated', () => {
    let typed: () => void = () => undefined;
    function Chat({ draft }: { draft: string }) {
      const markTyped = useTypedDraft(draft);
      return <button type="button" ref={() => void (typed = markTyped)}>Chat</button>;
    }
    const { rerender, unmount } = render(<Chat draft="Explain this map" />);
    expect(endingLosesWords()).toBe(false);
    act(() => typed());
    rerender(<Chat draft="Explain this map, slowly" />);
    expect(endingLosesWords()).toBe(true);
    rerender(<Chat draft="" />);
    rerender(<Chat draft="Next step" />);
    expect(endingLosesWords()).toBe(false);
    act(() => typed());
    expect(endingLosesWords()).toBe(true);
    unmount();
    expect(endingLosesWords()).toBe(false);
  });
});
