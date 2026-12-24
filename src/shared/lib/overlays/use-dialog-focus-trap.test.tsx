import { fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useDialogFocusTrap } from './use-dialog-focus-trap';

function Surface({ name, open = true, onEscape }: { name: string; open?: boolean; onEscape?: () => void }) {
  const ref = useDialogFocusTrap<HTMLDivElement>({ open, onEscape, initialFocus: 'none', restoreFocus: false });
  if (!open) return null;
  return (
    <div ref={ref} tabIndex={-1}>
      <button type="button">{`${name} first`}</button>
      <button type="button">{`${name} last`}</button>
    </div>
  );
}

function pressTab(): boolean {
  return !fireEvent.keyDown(window, { key: 'Tab' });
}

/** A dialog whose content focuses its own title after paint, the way full detail does. */
function TitledDialog({ onEscape }: { onEscape: () => void }) {
  const ref = useDialogFocusTrap<HTMLDivElement>({ open: true, onEscape, initialFocus: 'none' });
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);
  return (
    <div ref={ref} role="dialog" tabIndex={-1}>
      <h2 ref={title} tabIndex={-1}>
        title
      </h2>
    </div>
  );
}

/** A panel that closes on Escape and opens a dialog over itself; `onShown` runs before anything paints. */
function PanelUnderDialog({ open, onPanelEscape, onDialogEscape, onShown }: { open: boolean; onPanelEscape: () => void; onDialogEscape: () => void; onShown: () => void }) {
  useLayoutEffect(() => {
    if (open) onShown();
  }, [onShown, open]);
  return (
    <>
      <div onKeyDown={onPanelEscape}>
        <button type="button">opener</button>
      </div>
      {open ? <TitledDialog onEscape={onDialogEscape} /> : null}
    </>
  );
}

describe('useDialogFocusTrap', () => {
  it('holds focus and Escape from the commit that shows the dialog, so the panel behind answers no key', () => {
    const onPanelEscape = vi.fn();
    const onDialogEscape = vi.fn();
    const focusWhenShown: (string | null)[] = [];
    const onShown = () => {
      focusWhenShown.push(document.activeElement?.getAttribute('role') ?? document.activeElement?.textContent ?? null);
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    };
    const props = { onPanelEscape, onDialogEscape, onShown };
    const { rerender } = render(<PanelUnderDialog open={false} {...props} />);
    const opener = screen.getByText('opener');
    opener.focus();

    rerender(<PanelUnderDialog open {...props} />);
    expect(focusWhenShown).toEqual(['dialog']);
    expect(onDialogEscape).toHaveBeenCalledTimes(1);
    expect(onPanelEscape).not.toHaveBeenCalled();
    expect(screen.getByText('title')).toHaveFocus();

    rerender(<PanelUnderDialog open={false} {...props} />);
    expect(opener).toHaveFocus();
  });

  it('moves Tab inside the top dialog opened over another trapping surface', () => {
    render(
      <>
        <Surface name="sheet" />
        <Surface name="dialog" />
      </>,
    );
    screen.getByText('dialog first').focus();

    expect(pressTab()).toBe(true);
    expect(screen.getByText('dialog last')).toHaveFocus();
  });

  it('gives Escape to the top dialog only', () => {
    const closed: string[] = [];
    const surfaces = (dialogOpen: boolean) => (
      <>
        <Surface name="sheet" onEscape={() => closed.push('sheet')} />
        <Surface name="dialog" open={dialogOpen} onEscape={() => closed.push('dialog')} />
      </>
    );
    const { rerender } = render(surfaces(true));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toEqual(['dialog']);
    rerender(surfaces(false));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(closed).toEqual(['dialog', 'sheet']);
  });

  it('moves every Tab itself, so a browser that skips buttons in Tab order still reaches the next control', () => {
    render(<Surface name="dialog" />);
    screen.getByText('dialog first').focus();

    expect(pressTab()).toBe(true);
    expect(screen.getByText('dialog last')).toHaveFocus();
    expect(!fireEvent.keyDown(window, { key: 'Tab', shiftKey: true })).toBe(true);
    expect(screen.getByText('dialog first')).toHaveFocus();
  });

  it('leaves a Tab a control inside the dialog already handled alone', () => {
    render(<Surface name="dialog" />);
    const first = screen.getByText('dialog first');
    first.focus();
    first.addEventListener('keydown', (event) => event.preventDefault());

    fireEvent.keyDown(first, { key: 'Tab' });
    expect(first).toHaveFocus();
  });

  it('wraps Tab from the last control of the top dialog to its first, and Shift+Tab back', () => {
    render(
      <>
        <Surface name="sheet" />
        <Surface name="dialog" />
      </>,
    );
    screen.getByText('dialog last').focus();

    expect(pressTab()).toBe(true);
    expect(screen.getByText('dialog first')).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(screen.getByText('dialog last')).toHaveFocus();
  });

  it('hands Tab back to the surface underneath once the top dialog closes', () => {
    const { rerender } = render(
      <>
        <Surface name="sheet" />
        <Surface name="dialog" />
      </>,
    );
    rerender(
      <>
        <Surface name="sheet" />
        <Surface name="dialog" open={false} />
      </>,
    );
    screen.getByText('sheet last').focus();

    expect(pressTab()).toBe(true);
    expect(screen.getByText('sheet first')).toHaveFocus();
  });
});
