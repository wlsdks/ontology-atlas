import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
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
});
