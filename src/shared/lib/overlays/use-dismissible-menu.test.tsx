import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDismissibleMenu } from './use-dismissible-menu';

function Menu({ closeOnFocusAway }: { closeOnFocusAway?: boolean }) {
  const { open, setOpen, ref, surfaceRef } = useDismissibleMenu({ closeOnFocusAway });
  return (
    <main tabIndex={-1} data-testid="route">
      <div ref={ref}>
        <button type="button" aria-expanded={open} onClick={() => setOpen((wasOpen) => !wasOpen)}>
          Toggle
        </button>
      </div>
      {open ? (
        <div ref={(node) => { surfaceRef.current = node; }} tabIndex={-1}>
          <button type="button">Inside</button>
        </div>
      ) : null}
      <button type="button">Elsewhere</button>
    </main>
  );
}

const toggle = () => screen.getByRole('button', { name: 'Toggle' });

function openMenu() {
  fireEvent.click(toggle());
  expect(toggle()).toHaveAttribute('aria-expanded', 'true');
}

describe('useDismissibleMenu', () => {
  it('closes when focus moves outside the trigger and the surface', () => {
    render(<Menu closeOnFocusAway />);
    openMenu();

    act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());

    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('lets a press on the trigger close it once when the press parks focus on an ancestor, as WebKit does', () => {
    render(<Menu closeOnFocusAway />);
    openMenu();

    fireEvent.pointerDown(toggle());
    act(() => screen.getByTestId('route').focus());
    fireEvent.pointerUp(toggle());
    fireEvent.click(toggle());

    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on focus moving away once a press inside has ended', () => {
    render(<Menu closeOnFocusAway />);
    openMenu();
    const inside = screen.getByRole('button', { name: 'Inside' });
    fireEvent.pointerDown(inside);
    fireEvent.pointerUp(inside);

    act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());

    expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  });

  it('stays open on focus moving away unless the caller asks', () => {
    render(<Menu />);
    openMenu();

    act(() => screen.getByRole('button', { name: 'Elsewhere' }).focus());

    expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  });
});
