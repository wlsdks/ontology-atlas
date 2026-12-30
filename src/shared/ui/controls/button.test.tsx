import { act, fireEvent, render, screen } from '@testing-library/react';
import { useLayoutEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Button, buttonVariants } from './button';
import { BUSY_LABEL_DELAY_MS, BUSY_LABEL_HOLD_MS } from './use-busy-label';

describe('Button', () => {
  it('variant=danger drops the hue while disabled (the danger ink at opacity-55 measured 2.42:1)', () => {
    const cls = buttonVariants({ variant: 'danger' });
    expect(cls).toContain('disabled:text-[color:var(--color-text-primary)]');
    expect(cls).toContain('disabled:bg-[color:var(--color-overlay-1)]');
    expect(cls).toContain('disabled:border-[color:var(--color-overlay-3)]');
  });

  it('press travels on the translate property and stops under reduced motion', () => {
    render(<Button>m</Button>);
    const button = screen.getByRole('button');
    expect(button.className).toContain('transition-[color,background-color,border-color,box-shadow,translate]');
    expect(button.className).toContain('active:translate-y-px');
    expect(button.className).toContain('motion-reduce:active:translate-none');
    expect(button.className).not.toContain('transform');
  });

  it.each(['primary', 'outline', 'danger', 'ghost'] as const)('variant=%s waits readable, still, focusable and pressable', (variant) => {
    const onClick = vi.fn();
    render(<Button variant={variant} waiting onClick={onClick}>커밋</Button>);
    const button = screen.getByRole('button', { name: '커밋' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
    const classes = button.className.split(' ');
    expect(classes).toContain('text-[color:var(--color-text-quaternary)]');
    expect(classes).toContain('bg-transparent');
    expect(classes.filter((name) => /(^|:)(hover|active):/.test(name))).toEqual([]);
  });

  it('leaves a caller that sets aria-disabled itself as it was', () => {
    render(<><Button aria-disabled>복사</Button><Button>열기</Button></>);
    expect(screen.getByRole('button', { name: '복사' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: '복사' }).className).toBe(screen.getByRole('button', { name: '열기' }).className);
    expect(screen.getByRole('button', { name: '열기' })).not.toHaveAttribute('aria-disabled');
  });

  it('size=xs is the 28px press of a heading or a row', () => {
    render(<Button variant="outline" size="xs">버리기</Button>);
    expect(screen.getByRole('button').className.split(' ')).toEqual(expect.arrayContaining(['h-7', 'px-3', 'text-body', 'rounded-chip']));
  });
});

describe('Button busy', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const save = (busy: boolean) => <Button busy={busy} busyLabel="Saving…">Save</Button>;

  it('acts once when pressed twice, and keeps the focus', () => {
    const work = vi.fn();
    function Form() {
      const [saving, setSaving] = useState(false);
      return <Button busy={saving} disabled={saving} onClick={() => { work(); setSaving(true); }}>Save</Button>;
    }
    render(<Form />);
    const button = screen.getByRole<HTMLButtonElement>('button');
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(work).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(false);
    expect(document.activeElement).toBe(button);
  });

  it('does not send its form again', () => {
    const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault());
    const form = (busy: boolean) => <form onSubmit={onSubmit}><Button type="submit" busy={busy}>Save</Button></form>;
    const { rerender } = render(form(false));
    fireEvent.click(screen.getByRole('button'));
    rerender(form(true));
    fireEvent.click(screen.getByRole('button'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('is announced busy at once, and says so once the work outlasts a blink', () => {
    const { rerender } = render(save(false));
    expect(screen.getByRole('button', { name: 'Save' })).not.toHaveAttribute('aria-busy');
    rerender(save(true));
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).toHaveAttribute('aria-disabled', 'true');
    wait(BUSY_LABEL_DELAY_MS - 1);
    expect(button).toHaveAccessibleName('Save');
    wait(1);
    expect(button).toHaveAccessibleName('Saving…');
  });

  it('never changes its word for work that ends within the delay', () => {
    const { rerender } = render(save(false));
    rerender(save(true));
    wait(BUSY_LABEL_DELAY_MS - 1);
    rerender(save(false));
    wait(BUSY_LABEL_HOLD_MS);
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).not.toHaveAttribute('aria-busy');
  });

  it('changes no word in a dialog that is already fading out', () => {
    const inDialog = (busy: boolean, leaving: boolean) => <div inert={leaving || undefined}>{save(busy)}</div>;
    const { rerender } = render(inDialog(false, false));
    rerender(inDialog(true, true));
    wait(BUSY_LABEL_DELAY_MS);
    expect(screen.queryByText('Saving…')).toBeNull();
  });

  it('never says the next act is under way for the work of the one before it', () => {
    const { rerender } = render(<Button busy busyLabel="Bringing it back…">Bring back</Button>);
    rerender(<Button busy={false} busyLabel="Clearing…">Clear</Button>);
    const button = screen.getByRole('button', { name: 'Clear' });
    expect(button).not.toHaveAttribute('aria-busy');
    rerender(<Button busy busyLabel="Clearing 1 of 2…">Clear</Button>);
    wait(BUSY_LABEL_DELAY_MS);
    rerender(<Button busy busyLabel="Clearing 2 of 2…">Clear</Button>);
    expect(button).toHaveAccessibleName('Clearing 2 of 2…');
  });

  it('says at once what was already under way when it appeared', () => {
    render(save(true));
    expect(screen.getByRole('button')).toHaveAccessibleName('Saving…');
  });

  it('keeps the word long enough to read, and stays busy and lit until it goes', () => {
    const held = (busy: boolean) => <Button busy={busy} disabled busyLabel="Saving…">Save</Button>;
    const { rerender } = render(held(false));
    rerender(held(true));
    wait(BUSY_LABEL_DELAY_MS);
    rerender(held(false));
    wait(BUSY_LABEL_HOLD_MS - 1);
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Saving…' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button.disabled).toBe(false);
    wait(1);
    expect(button).toHaveAccessibleName('Save');
    expect(button.disabled).toBe(true);
  });

  it('says no busy word once the work has ended, though its delay runs out in that same moment', () => {
    const press = vi.fn();
    function Ending({ busy }: { busy: boolean }) {
      // Between the commit that ends the work and whatever React runs later.
      useLayoutEffect(() => {
        if (!busy) vi.advanceTimersByTime(1);
      }, [busy]);
      return <Button busy={busy} busyLabel="Saving…" onClick={press}>Save</Button>;
    }
    const { rerender } = render(<Ending busy={false} />);
    rerender(<Ending busy />);
    wait(BUSY_LABEL_DELAY_MS - 1);
    rerender(<Ending busy={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(press).toHaveBeenCalledOnce();
  });

  it('holds the width of the wider word from the start, and reads as the one it shows', () => {
    const { rerender } = render(save(false));
    const button = screen.getByRole('button');
    const rest = screen.getByText('Save');
    const held = rest.nextElementSibling;
    expect(button).toHaveTextContent(/^Save$/);
    expect(rest.parentElement).toHaveClass('grid');
    expect(held).toHaveAttribute('data-holds', 'Saving…');
    for (const label of [rest, held]) expect(label).toHaveClass('col-start-1', 'row-start-1');
    rerender(save(true));
    wait(BUSY_LABEL_DELAY_MS);
    expect(rest).toHaveClass('invisible');
    expect(screen.getByText('Saving…')).toHaveClass('col-start-1', 'row-start-1');
  });
});
