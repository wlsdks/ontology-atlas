import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HourTrace, hourTraceGeometry, type HourSamples } from './hour-trace';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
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
/** Each horizontal run as [x0, x1], following the pen from `M` and `H` commands. */
function runs(path: string): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  let x = 0;
  for (const [, command, first] of path.matchAll(/([MHV])([\d.]+)/g)) {
    if (command === 'M') x = Number(first);
    if (command === 'H') {
      found.push([x, Number(first)]);
      x = Number(first);
    }
  }
  return found;
}

describe('hourTraceGeometry', () => {
  it('joins samples 5 s apart into one stepped line, and draws samples 20 s apart as separate steps', () => {
    const joined = hourTraceGeometry(samplesOf(evenly(120, 5 * SECOND, index => (index % 2 ? 3 : 6))), 800, 12);
    expect(subpaths(joined.path)).toBe(1);
    const apart = hourTraceGeometry(samplesOf(evenly(30, 20 * SECOND, () => 4)), 800, 12);
    expect(subpaths(apart.path)).toBe(30);
  });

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

  it('shows 8 hidden minutes as a gap with no step across it', () => {
    const before = evenly(240, 5 * SECOND, () => 4);
    const after = evenly(24, 5 * SECOND, () => 7, 240 * 5 * SECOND + 8 * MINUTE);
    const geometry = hourTraceGeometry(samplesOf([...before, ...after]), 600, 12);
    expect(geometry.gaps).toHaveLength(1);
    const [gap] = geometry.gaps;
    // 8 minutes of 60 at 600 px is 80 px.
    expect(gap.rightPx - gap.leftPx).toBeGreaterThanOrEqual(78);
    expect(gap.rightPx - gap.leftPx).toBeLessThanOrEqual(81);
    const middle = (gap.leftPx + gap.rightPx) / 2;
    expect(runs(geometry.path).some(([x0, x1]) => x0 < middle && middle < x1)).toBe(false);
    expect(subpaths(geometry.path)).toBe(2);
  });

  it('puts now at the right edge and starts the first run at its first sample', () => {
    const geometry = hourTraceGeometry(samplesOf(evenly(12, 5 * SECOND, () => 6)), 600, 12);
    const drawn = runs(geometry.path);
    expect(drawn.at(-1)?.[1]).toBe(600);
    // A minute of samples at 600 px is the last 10 px.
    expect(drawn[0][0]).toBeGreaterThanOrEqual(589);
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

  it('labels a hidden span inside its gap, whole, on a ground of its own', () => {
    const pairs = [...evenly(240, 5 * SECOND, () => 4), ...evenly(24, 5 * SECOND, () => 7, 240 * 5 * SECOND + 15 * MINUTE)];
    render(<HourTrace samples={samplesOf(pairs)} capacity={12} labels={LABELS} />);
    const label = screen.getByText('While Workshop was closed');
    expect(label).toHaveAttribute('data-text-ground');
    expect(screen.queryByText('Closed')).toBeNull();
    expect(screen.getByText('12 cores')).toHaveAttribute('data-text-ground');
  });

  it('shortens the label in a narrow gap and drops it in a gap too narrow for either', () => {
    // 8 minutes at 600 px is 80 px: the short word.
    const eight = [...evenly(240, 5 * SECOND, () => 4), ...evenly(24, 5 * SECOND, () => 7, 240 * 5 * SECOND + 8 * MINUTE)];
    const { rerender } = render(<HourTrace samples={samplesOf(eight)} capacity={12} labels={LABELS} />);
    expect(screen.getByText('Closed')).toBeInTheDocument();
    // 3 minutes is 30 px: no word.
    const three = [...evenly(240, 5 * SECOND, () => 4), ...evenly(24, 5 * SECOND, () => 7, 240 * 5 * SECOND + 3 * MINUTE)];
    rerender(<HourTrace samples={samplesOf(three)} capacity={12} labels={LABELS} />);
    expect(screen.queryByText('Closed')).toBeNull();
    expect(screen.queryByText('While Workshop was closed')).toBeNull();
  });

  it('draws the capacity dashed and the trace once samples exist; nothing of the trace before', () => {
    const { container, rerender } = render(<HourTrace samples={null} capacity={12} labels={LABELS} />);
    expect(container.querySelector('[data-trace-line]')).toBeNull();
    rerender(<HourTrace samples={samplesOf(evenly(10, 5 * SECOND, () => 3))} capacity={12} labels={LABELS} />);
    expect(container.querySelector('[data-trace-capacity]')).toHaveAttribute('stroke-dasharray');
    expect(container.querySelector('[data-trace-line]')?.getAttribute('d')).toMatch(/^M/);
  });
});
