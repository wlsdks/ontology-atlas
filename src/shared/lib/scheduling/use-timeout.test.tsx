import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTimeout } from './use-timeout';
import { useDebounced } from './use-debounced';

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.UTC(2026, 0, 1)); });
afterEach(() => { vi.useRealTimers(); });

function Timeout({ delay, onFire }: { delay: number | null; onFire: () => void }) {
  useTimeout(onFire, delay === null ? null : { after: delay });
  return null;
}

describe('useTimeout after a delay', () => {
  it('runs once after the delay, and never once unmounted or disarmed', () => {
    const fire = vi.fn();
    const view = render(<Timeout delay={100} onFire={fire} />);
    act(() => { vi.advanceTimersByTime(99); });
    expect(fire).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(fire).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(fire).toHaveBeenCalledTimes(1);

    const late = vi.fn();
    view.rerender(<Timeout delay={50} onFire={late} />);
    view.rerender(<Timeout delay={null} onFire={late} />);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(late).not.toHaveBeenCalled();
  });

  it('starts again when the delay changes and runs the latest callback', () => {
    const first = vi.fn();
    const second = vi.fn();
    const view = render(<Timeout delay={100} onFire={first} />);
    act(() => { vi.advanceTimersByTime(80); });
    view.rerender(<Timeout delay={60} onFire={second} />);
    act(() => { vi.advanceTimersByTime(59); });
    expect(second).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('useTimeout at a stated time', () => {
  function Deadline({ at, onFire }: { at: number | null; onFire: () => void }) {
    useTimeout(onFire, at === null ? null : { at });
    return null;
  }

  it('runs at the stated time, at once when it is past, and never for no time', () => {
    const fire = vi.fn();
    const view = render(<Deadline at={Date.now() + 500} onFire={fire} />);
    act(() => { vi.advanceTimersByTime(499); });
    expect(fire).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    expect(fire).toHaveBeenCalledTimes(1);

    view.rerender(<Deadline at={Date.now() - 10} onFire={fire} />);
    act(() => { vi.advanceTimersByTime(0); });
    expect(fire).toHaveBeenCalledTimes(2);

    view.rerender(<Deadline at={Number.NaN} onFire={fire} />);
    act(() => { vi.advanceTimersByTime(10_000); });
    expect(fire).toHaveBeenCalledTimes(2);
  });
});

describe('useDebounced', () => {
  function Debounced({ value }: { value: string }) {
    return <output>{useDebounced(value, 200)}</output>;
  }

  it('answers the first value at once and a new one only once it holds still', () => {
    const view = render(<Debounced value="a" />);
    const shown = () => view.container.querySelector('output')?.textContent;
    expect(shown()).toBe('a');
    view.rerender(<Debounced value="ab" />);
    act(() => { vi.advanceTimersByTime(150); });
    view.rerender(<Debounced value="abc" />);
    act(() => { vi.advanceTimersByTime(150); });
    expect(shown()).toBe('a');
    act(() => { vi.advanceTimersByTime(50); });
    expect(shown()).toBe('abc');
  });
});
