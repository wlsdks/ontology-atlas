import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { answerAskedClose, askedClose, closeKeepingUnsavedText, dropUnsavedText, hasUnsavedText, leaveUnsavedText, moveDropsUnsavedText, useUnsavedText } from './unsaved-text';

const REPLACED_BY = ['slug'];
const at = (pathname: string, search: object = {}) => ({ pathname, search });

function Form({ unsaved, replacedBy }: { unsaved: boolean; replacedBy?: string[] }) {
  const saved = useUnsavedText(unsaved, replacedBy);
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
