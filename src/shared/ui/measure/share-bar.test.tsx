import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ShareBar, shareFraction, shareScaleMax } from './share-bar';

afterEach(cleanup);

describe('shareScaleMax', () => {
  it.each([
    [[0.5, 0.25, 0.09], 0.5],
    [[0.51], 0.6],
    [[0.018, 0.004], 0.1],
    [[], 0.1],
    [[1.4], 1],
    [[0.3], 0.3],
  ])('rounds the largest of %j up to the next tenth, between a tenth and the whole', (shares, max) => {
    expect(shareScaleMax(shares)).toBeCloseTo(max, 10);
  });
});

describe('shareFraction', () => {
  it('places a share on the scale and keeps a small one visible', () => {
    expect(shareFraction(0.25, 0.5)).toBe(0.5);
    expect(shareFraction(0, 0.5)).toBe(0);
    expect(shareFraction(0.0001, 0.5)).toBeGreaterThan(0);
    expect(shareFraction(2, 0.5)).toBe(1);
  });
});

describe('ShareBar', () => {
  it('fills to its share and marks the bar where it stands on the same scale', () => {
    const { container } = render(<ShareBar share={0.25} scaleMax={0.5} threshold={0.02} tone="act" />);
    const bar = container.firstElementChild as HTMLElement;
    expect(bar.dataset.share).toBe('0.25');
    expect(bar.dataset.barThreshold).toBe('0.02');
    expect((bar.querySelector('[data-share-fill]') as HTMLElement).style.width).toBe('50%');
    expect((bar.querySelector('[data-share-tick]') as HTMLElement).style.left).toBe('4%');
  });

  it('draws the empty track and the tick when nothing is measured yet', () => {
    const { container } = render(<ShareBar share={null} scaleMax={0.5} threshold={0.02} tone="quiet" />);
    const bar = container.firstElementChild as HTMLElement;
    expect(bar.dataset.share).toBeUndefined();
    expect(bar.querySelector('[data-share-fill]')).toBeNull();
    expect(bar.querySelector('[data-share-tick]')).not.toBeNull();
  });
});
