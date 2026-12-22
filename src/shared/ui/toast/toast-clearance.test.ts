import { describe, expect, it } from 'vitest';

import { clearToastPlace, TOAST_CONTROL_GAP_PX, type ToastBox } from './toast-clearance';

const WINDOW = { left: 0, width: 1040 };
/** A toast 400 wide and 44 tall, centred at the floor of a 1040x720 window. */
const TOAST: ToastBox = { left: 320, right: 720, top: 660, bottom: 704 };

const across = (controls: ToastBox[]) => (top: number, bottom: number) =>
  controls.filter((control) => control.top < bottom && control.bottom > top);

function place(controls: ToastBox[], ceiling?: number): ToastBox | null {
  const move = clearToastPlace(TOAST, WINDOW, across(controls), ceiling);
  return move && {
    left: TOAST.left + move.shift,
    right: TOAST.right + move.shift,
    top: TOAST.top - move.lift,
    bottom: TOAST.bottom - move.lift,
  };
}

const overlaps = (a: ToastBox, b: ToastBox) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

describe('clearToastPlace', () => {
  it('keeps its own place with nothing under it', () => {
    expect(clearToastPlace(TOAST, WINDOW, across([]))).toEqual({ shift: 0, lift: 0 });
    expect(clearToastPlace(TOAST, WINDOW, across([{ left: 0, right: 1040, top: 0, bottom: 600 }]))).toEqual({ shift: 0, lift: 0 });
  });

  it('moves the shorter way aside from one button, and no further than the gap', () => {
    const button = { left: 690, right: 760, top: 664, bottom: 700 };
    const now = place([button])!;
    expect(now.right).toBe(button.left - TOAST_CONTROL_GAP_PX);
    expect(now.top).toBe(TOAST.top);
  });

  it('rises above a row of buttons that fills its line', () => {
    const row = [0, 260, 520, 780].map((left) => ({ left, right: left + 250, top: 660, bottom: 700 }));
    const now = place(row)!;
    expect(row.some((button) => overlaps(now, button))).toBe(false);
    expect(now.bottom).toBe(row[0]!.top - TOAST_CONTROL_GAP_PX);
    expect(now.left).toBe(TOAST.left);
  });

  it('stays inside the window when a control stands in its way there', () => {
    const composer = { left: 100, right: 1030, top: 600, bottom: 700 };
    const now = place([composer])!;
    expect(now.left).toBeGreaterThanOrEqual(0);
    expect(now.right).toBeLessThanOrEqual(WINDOW.width);
    expect(overlaps(now, composer)).toBe(false);
  });

  it('answers null when nothing below the ceiling has room, so the caller can count fewer controls', () => {
    const rows = Array.from({ length: 24 }, (_, index) => ({ left: 0, right: 1040, top: index * 30, bottom: index * 30 + 28 }));
    expect(place(rows, 432)).toBeNull();
  });
});
