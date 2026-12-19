import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { dropUnsavedText, hasUnsavedText, moveDropsUnsavedText, useUnsavedText } from './unsaved-text';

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
