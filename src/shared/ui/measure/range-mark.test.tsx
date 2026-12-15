import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RangeMark, rangeFraction, rangeScaleMax } from './range-mark';

afterEach(cleanup);

describe('RangeMark', () => {
  it('draws the usual range as a band, the average before as a tick and the average after as a dot', () => {
    const { container } = render(<RangeMark low={72} high={118} before={96} after={41} max={200} verdict="helped" />);
    const root = container.firstElementChild as HTMLElement;
    const band = root.querySelector<HTMLElement>('[data-range-band]')!;
    expect(band.style.left).toBe('36%');
    expect(band.style.width).toBe('23%');
    expect(root.querySelector<HTMLElement>('[data-range-before]')!.style.left).toBe('48%');
    const dot = root.querySelector<HTMLElement>('[data-range-after]')!;
    expect(dot.style.left).toBe('20.5%');
    expect(dot.className).toContain('--color-status-success');
  });

  it('draws a hairline track, a band in quaternary ink, and a tick that stands out on the band', () => {
    const { container } = render(<RangeMark low={72} high={118} before={96} after={41} max={200} verdict={null} />);
    const track = container.querySelector<HTMLElement>('[data-range-track]')!;
    expect(track.className).toContain('h-px');
    expect(track.className).toContain('--color-border-strong');
    const band = container.querySelector<HTMLElement>('[data-range-band]')!;
    expect(band.className).toContain('--color-text-quaternary');
    expect(band.className).toContain('h-1.5');
    expect(container.querySelector<HTMLElement>('[data-range-before]')!.className).toContain('--color-text-secondary');
    const dot = container.querySelector<HTMLElement>('[data-range-after]')!;
    expect(dot.className).toContain('size-3');
    expect(dot.className).not.toMatch(/\bring-/);
  });

  it.each([
    ['worse', '--color-amber-source-a90'],
    ['same', '--color-text-secondary'],
    ['notEnough', '--color-text-secondary'],
    [null, '--color-text-secondary'],
  ] as const)('inks the after dot of a %s verdict with %s', (verdict, ink) => {
    const { container } = render(<RangeMark low={1} high={2} before={1.5} after={1} max={3} verdict={verdict} />);
    expect(container.querySelector<HTMLElement>('[data-range-after]')!.className).toContain(ink);
  });

  it('draws no band without a range and no dot while the change is still watched', () => {
    const { container } = render(<RangeMark low={null} high={null} before={38} after={null} max={60} verdict={null} />);
    expect(container.querySelector('[data-range-band]')).toBeNull();
    expect(container.querySelector('[data-range-after]')).toBeNull();
    expect(container.querySelector('[data-range-before]')).not.toBeNull();
  });
});

describe('the range scale', () => {
  it('leaves a fifth of room past the largest value and places values on it', () => {
    expect(rangeScaleMax([72, 118, 96, null])).toBeCloseTo(141.6, 10);
    expect(rangeScaleMax([null])).toBe(1);
    expect(rangeFraction(50, 100)).toBe(0.5);
    expect(rangeFraction(null, 100)).toBeNull();
    expect(rangeFraction(200, 100)).toBe(1);
  });
});
