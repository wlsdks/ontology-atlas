import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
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

describe('useDialogFocusTrap', () => {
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

  it('wraps Tab from the last control of the top dialog to its first', () => {
    render(
      <>
        <Surface name="sheet" />
        <Surface name="dialog" />
      </>,
    );
    screen.getByText('dialog last').focus();

    expect(pressTab()).toBe(true);
    expect(screen.getByText('dialog first')).toHaveFocus();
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
