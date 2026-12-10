import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AgeFigure, ageParts } from './age-figure';

afterEach(cleanup);

describe('AgeFigure', () => {
  it('splits an age past the hour into hours and minutes', () => {
    expect(ageParts(41)).toEqual({ hours: 0, minutes: 41 });
    expect(ageParts(125.7)).toEqual({ hours: 2, minutes: 5 });
    expect(ageParts(-3)).toEqual({ hours: 0, minutes: 0 });
  });

  it('writes the age in tabular figures with its duration, amber to watch and the act ink to act', () => {
    const { container, rerender } = render(<AgeFigure minutes={6} label="6 min" tone="watch" />);
    const time = container.querySelector('time')!;
    expect(time.getAttribute('dateTime')).toBe('PT6M');
    expect(time.textContent).toBe('6 min');
    expect(time.className).toContain('tabular-nums');
    expect(time.className).toContain('text-[color:var(--color-status-warning)]');
    rerender(<AgeFigure minutes={31} label="31 min" tone="act" />);
    expect(container.querySelector('time')!.className).toContain('text-[color:var(--workshop-act-text)]');
  });
});
