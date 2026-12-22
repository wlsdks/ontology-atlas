import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Button, buttonVariants } from './button';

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
