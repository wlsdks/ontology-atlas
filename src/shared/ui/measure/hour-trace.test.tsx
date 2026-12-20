import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HourTrace, hourTraceGeometry, type HourSamples } from './hour-trace';

const SECOND = 1000;
const LABELS = { capacity: '12 cores', gap: 'While Workshop was closed', gapShort: 'Closed' };

/** Samples from `[time, value]` pairs, oldest first; `NaN` is a sample that read nothing. */
function samplesOf(pairs: ReadonlyArray<readonly [number, number]>): HourSamples {
  return { times: Float64Array.from(pairs, ([time]) => time), values: Float64Array.from(pairs, ([, value]) => value), first: 0, count: pairs.length };
}

/** `count` samples `stepMs` apart from `startMs`, valued by `valueAt`. */
function evenly(count: number, stepMs: number, valueAt: (index: number) => number, startMs = 0): Array<[number, number]> {
  return Array.from({ length: count }, (_, index) => [startMs + index * stepMs, valueAt(index)]);
}

const subpaths = (path: string) => path.match(/M/g)?.length ?? 0;
const steps = (path: string) => path.match(/H/g)?.length ?? 0;
/** Every y the path stands at: each `M`'s y and each `V`. */
const heights = (path: string) => [...path.matchAll(/M[\d.]+ ([\d.]+)|V([\d.]+)/g)].map(([, moveY, lineY]) => Number(moveY ?? lineY));

describe('hourTraceGeometry', () => {
  it('draws a failed sample as a gap, never as a zero', () => {
    const zero = heights(hourTraceGeometry(samplesOf([[0, 0], [5 * SECOND, 0]]), 800, 12).path)[0];
    const pairs = [...evenly(60, 5 * SECOND, () => 4), [300 * SECOND, Number.NaN] as [number, number], ...evenly(60, 5 * SECOND, () => 5, 305 * SECOND)];
    const geometry = hourTraceGeometry(samplesOf(pairs), 800, 12);
    expect(subpaths(geometry.path)).toBe(2);
    expect(heights(geometry.path)).not.toContain(zero);
    // The failed sample is no hidden span, so it carries no label.
    expect(geometry.gaps).toEqual([]);
  });

  it.each([200, 360.6, 470, 792])('never has more steps than its %d px', widthPx => {
    const alternating = hourTraceGeometry(samplesOf(evenly(720, 5 * SECOND - 1, index => (index % 2 ? 2 : 9))), widthPx, 12);
    expect(steps(alternating.path)).toBeLessThanOrEqual(Math.floor(widthPx));
    expect(steps(alternating.path)).toBeGreaterThan(0);
  });
});

/** A `ResizeObserver` that reports one width, as the browser does once a box is laid out. */
function observeWidth(widthPx: number) {
  vi.stubGlobal('ResizeObserver', class {
    private readonly report: ResizeObserverCallback;
    constructor(report: ResizeObserverCallback) {
      this.report = report;
    }
    observe(target: Element) {
      this.report([{ target, contentRect: { width: widthPx } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  });
}

/** Samples that count how often a path is computed from them: the geometry reads `count` once a path. */
function counted(pairs: ReadonlyArray<readonly [number, number]>) {
  const base = samplesOf(pairs);
  const reads = { count: 0 };
  const samples: HourSamples = {
    times: base.times,
    values: base.values,
    first: 0,
    get count() {
      reads.count += 1;
      return base.count;
    },
  };
  return { samples, reads };
}

describe('HourTrace', () => {
  beforeEach(() => observeWidth(600));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('recomputes its path once for each new sample set, never on a render without one', () => {
    const first = counted(evenly(100, 5 * SECOND, () => 3));
    const { rerender } = render(<HourTrace samples={first.samples} capacity={12} labels={LABELS} />);
    rerender(<HourTrace samples={first.samples} capacity={12} labels={{ ...LABELS }} />);
    rerender(<HourTrace samples={first.samples} capacity={12} labels={LABELS} />);
    expect(first.reads.count).toBe(1);
    const second = counted(evenly(101, 5 * SECOND, () => 3));
    rerender(<HourTrace samples={second.samples} capacity={12} labels={LABELS} />);
    expect(second.reads.count).toBe(1);
    expect(first.reads.count).toBe(1);
  });
});
