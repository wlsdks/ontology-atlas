import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { focusAfterPaint } from './focus-after-paint';

let frames: FrameRequestCallback[] = [];
function paint(count: number) {
  for (let frame = 0; frame < count; frame += 1) {
    const due = frames;
    frames = [];
    for (const callback of due) callback(performance.now());
  }
}

describe('focusAfterPaint', () => {
  let opener: HTMLButtonElement;
  let panel: HTMLDivElement;
  beforeEach(() => {
    frames = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => frames.push(callback));
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((handle) => {
      frames = frames.filter((_, index) => index + 1 !== handle);
    });
    opener = document.body.appendChild(document.createElement('button'));
    panel = document.body.appendChild(document.createElement('div'));
    panel.tabIndex = -1;
    opener.focus();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('focuses the element in neither the frame that asked nor the next, then in the one after', () => {
    focusAfterPaint(panel);
    paint(1);
    expect(document.activeElement).toBe(opener);
    paint(1);
    expect(document.activeElement).toBe(panel);
  });

  it('a key pressed at once lands on the element, focused before the key reaches its target', () => {
    focusAfterPaint(panel);
    let reached: Element | null = null;
    panel.addEventListener('keydown', (event) => {
      reached = event.target as Element;
    });
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(panel);
    /* Focus moves in the capture phase; the event already dispatched keeps its first target. */
    expect(reached).toBeNull();
    const next = new KeyboardEvent('keydown', { key: 'a', bubbles: true });
    document.activeElement!.dispatchEvent(next);
    expect(reached).toBe(panel);
    paint(2);
    expect(document.activeElement).toBe(panel);
  });

  it('leaves focus where a pointer press put it, and its cleanup cancels a focus not yet given', () => {
    focusAfterPaint(panel);
    window.dispatchEvent(new Event('pointerdown'));
    paint(2);
    expect(document.activeElement).toBe(opener);

    const stop = focusAfterPaint(panel);
    stop();
    paint(2);
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(opener);
  });
});
