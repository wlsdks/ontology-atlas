import { act, fireEvent, render } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTranscriptFollow } from './use-transcript-follow';

const CLIENT_HEIGHT = 600;
let clientHeight = CLIENT_HEIGHT;
let laidOut: () => void;
let reducedMotion = true;
const frames = new Map<number, FrameRequestCallback>();
let lastFrame = 0;
let follow: () => void;

function drawFrames() {
  while (frames.size > 0) {
    const due = [...frames.values()];
    frames.clear();
    due.forEach((frame) => frame(performance.now()));
  }
}

function Transcript() {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const { jumpVisible, follow: askForTheEnd } = useTranscriptFollow({ scrollerRef, contentRef, reducedMotion });
  useEffect(() => { follow = askForTheEnd; }, [askForTheEnd]);
  return (
    <div ref={scrollerRef} data-testid="scroller">
      <div ref={contentRef}>{jumpVisible ? 'jump' : 'at the end'}</div>
    </div>
  );
}

/** A box that clamps its offset when its content gets shorter, as a browser does at layout. */
function transcriptOf(scrollHeight: number) {
  const view = render(<Transcript />);
  const scroller = view.getByTestId('scroller');
  let height = scrollHeight;
  let top = 0;
  Object.defineProperties(scroller, {
    clientHeight: { get: () => clientHeight },
    scrollHeight: { get: () => height },
    scrollTop: { get: () => top, set: (next: number) => { top = Math.min(Math.max(0, next), height - CLIENT_HEIGHT); } },
  });
  const layOut = (next: number, { drawn = true, reported = true } = {}) => {
    height = next;
    scroller.scrollTop = top;
    if (!reported) return;
    act(() => {
      laidOut();
      if (drawn) drawFrames();
    });
  };
  layOut(scrollHeight);
  return { view, scroller, layOut };
}

describe('useTranscriptFollow', () => {
  beforeEach(() => {
    frames.clear();
    reducedMotion = true;
    clientHeight = CLIENT_HEIGHT;
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
      lastFrame += 1;
      frames.set(lastFrame, frame);
      return lastFrame;
    });
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => { frames.delete(handle); });
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { laidOut = callback; }
      observe() {}
      disconnect() {}
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps following when finished steps fold into one row and later text arrives', () => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    expect(scroller.scrollTop).toBe(4_400);
    layOut(4_960);
    expect(scroller.scrollTop).toBe(4_360);
    layOut(5_200);
    expect(scroller.scrollTop).toBe(4_600);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('keeps following when rows fold during a glide and new text lands before the next frame', () => {
    reducedMotion = false;
    const { view, scroller, layOut } = transcriptOf(5_000);
    // A glide is under way and its next frame is late, as in a window that is not on show.
    layOut(5_100, { drawn: false });
    expect(frames.size).toBeGreaterThan(0);
    layOut(4_900, { drawn: false });
    layOut(5_200, { drawn: false });
    act(() => { fireEvent.scroll(scroller); });
    act(drawFrames);
    expect(scroller.scrollTop).toBe(4_600);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('keeps following when a row leaves and longer text comes before the next layout is reported', async () => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    const row = scroller.firstElementChild!.appendChild(document.createElement('p'));
    await act(async () => {});
    row.remove();
    layOut(4_900, { reported: false });
    await act(async () => {});
    layOut(5_200);
    expect(scroller.scrollTop).toBe(4_600);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('keeps following when a row leaves and a longer one stands in its place before anything is reported', async () => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    const row = scroller.firstElementChild!.appendChild(document.createElement('p'));
    await act(async () => {
      layOut(4_960, { reported: false });
      layOut(5_045, { reported: false });
      row.remove();
    });
    layOut(5_045);
    expect(scroller.scrollTop).toBe(4_445);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('keeps following when text comes while a row is still folding', () => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    layOut(4_990);
    layOut(4_970, { reported: false });
    layOut(5_060);
    expect(scroller.scrollTop).toBe(4_460);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('leaves a reader whom something took further up than one view while a row folds', () => {
    const { scroller, layOut } = transcriptOf(5_000);
    layOut(4_990);
    scroller.scrollTop = 1_000;
    fireEvent.scroll(scroller);
    layOut(5_060);
    expect(scroller.scrollTop).toBe(1_000);
  });

  it('leaves a person who drags the bar up while a row folds', () => {
    const { scroller, layOut } = transcriptOf(5_000);
    layOut(4_990);
    fireEvent.pointerDown(scroller);
    scroller.scrollTop = 3_000;
    fireEvent.scroll(scroller);
    layOut(5_060);
    expect(scroller.scrollTop).toBe(3_000);
  });

  it('stands still under a press while text comes, with nothing over the pressed row, and goes on after it', () => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    const before = scroller.scrollTop;
    fireEvent.pointerDown(scroller);
    layOut(5_400);
    expect(scroller.scrollTop).toBe(before);
    expect(view.container).toHaveTextContent('at the end');
    fireEvent.pointerUp(window);
    act(() => drawFrames());
    expect(scroller.scrollTop).toBe(5_400 - CLIENT_HEIGHT);
    expect(view.container).toHaveTextContent('at the end');
  });

  it('brings a reader back to their line after the screen was away while more text came', () => {
    const { scroller, layOut } = transcriptOf(5_000);
    fireEvent.wheel(scroller, { deltaY: -400 });
    fireEvent.scroll(scroller);
    expect(scroller.scrollTop).toBe(4_000);

    // A screen that is away draws no box, and the browser sets its offset to 0.
    clientHeight = 0;
    scroller.scrollTop = 0;
    fireEvent.scroll(scroller);
    layOut(5_400);
    scroller.scrollTop = 0;
    clientHeight = CLIENT_HEIGHT;
    layOut(5_400);
    expect(scroller.scrollTop).toBe(4_000);
  });

  it.each([
    ['a button in it takes the focus', (scroller: HTMLElement) => fireEvent.focusIn(scroller.firstElementChild!)],
    ['its reset scroll is told', (scroller: HTMLElement) => fireEvent.scroll(scroller)],
  ])('comes back to the end when %s before the new size is reported', (_first, happens) => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    clientHeight = 0;
    layOut(5_000);
    clientHeight = CLIENT_HEIGHT;
    scroller.scrollTop = 0;
    act(() => { happens(scroller); });
    layOut(5_000);
    expect(scroller.scrollTop).toBe(4_400);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('follows again when text lands between the return to the end and its scroll event', () => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    fireEvent.wheel(scroller, { deltaY: -900 });
    fireEvent.scroll(scroller);
    expect(view.queryByText('jump')).not.toBeNull();
    scroller.scrollTop = 4_400;
    layOut(5_200);
    fireEvent.scroll(scroller);
    act(drawFrames);
    expect(scroller.scrollTop).toBe(4_600);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('follows again when the wheel stopped at the end as it was a frame before a line landed', () => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    fireEvent.wheel(scroller, { deltaY: -900 });
    fireEvent.scroll(scroller);
    layOut(5_030, { drawn: false });
    scroller.scrollTop = 4_400;
    act(() => { fireEvent.scroll(scroller); drawFrames(); });
    expect(scroller.scrollTop).toBe(4_430);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('leaves a person who scrolls down and stops short of an end already on screen', () => {
    const { scroller, layOut } = transcriptOf(5_000);
    fireEvent.wheel(scroller, { deltaY: -900 });
    fireEvent.scroll(scroller);
    layOut(5_030);
    scroller.scrollTop = 4_400;
    fireEvent.scroll(scroller);
    layOut(5_200);
    expect(scroller.scrollTop).toBe(4_400);
  });

  it('brings a new request into view when a row that left moved the box up just before it', () => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    layOut(4_900, { reported: false });
    layOut(5_035, { reported: false });
    act(() => { follow(); drawFrames(); });
    expect(scroller.scrollTop).toBe(4_435);
    layOut(5_200);
    expect(scroller.scrollTop, 'its answer is followed').toBe(4_600);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('brings a person who had scrolled up to their own new request, and lets them leave again', () => {
    const { scroller, layOut } = transcriptOf(5_000);
    fireEvent.wheel(scroller, { deltaY: -900 });
    fireEvent.scroll(scroller);
    layOut(5_200);
    expect(scroller.scrollTop, 'the agent does not pull them down').toBe(3_500);
    act(() => { follow(); drawFrames(); });
    expect(scroller.scrollTop).toBe(4_600);
    fireEvent.wheel(scroller, { deltaY: -400 });
    layOut(5_400);
    expect(scroller.scrollTop).toBe(4_200);
  });

  it('keeps following when a box that grew was clamped against a taller one than it became', () => {
    const { view, scroller, layOut } = transcriptOf(5_000);
    // As WebKit leaves it where a card goes and a lower row comes in its place in one drawing.
    clientHeight = CLIENT_HEIGHT + 104;
    scroller.scrollTop = 4_400 - 144;
    act(() => { fireEvent.scroll(scroller); });
    layOut(5_000);
    expect(scroller.scrollTop).toBe(4_296);
    layOut(5_100);
    expect(scroller.scrollTop).toBe(4_396);
    expect(view.queryByText('jump')).toBeNull();
  });

  it('leaves a person who drags the bar up while the box grows', () => {
    const { scroller, layOut } = transcriptOf(5_000);
    fireEvent.pointerDown(scroller);
    clientHeight = CLIENT_HEIGHT + 104;
    scroller.scrollTop = 4_000;
    act(() => { fireEvent.scroll(scroller); });
    layOut(5_200);
    expect(scroller.scrollTop).toBe(4_000);
    fireEvent.pointerUp(window);
  });

  it('leaves a person who dragged the bar up where they are', () => {
    const { scroller, layOut } = transcriptOf(5_000);
    scroller.scrollTop = 4_000;
    layOut(5_200);
    layOut(5_400);
    expect(scroller.scrollTop).toBe(4_000);
  });
});
