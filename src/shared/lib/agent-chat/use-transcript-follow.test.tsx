import { act, fireEvent, render } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTranscriptFollow } from './use-transcript-follow';

const CLIENT_HEIGHT = 600;
let clientHeight = CLIENT_HEIGHT;
let laidOut: () => void;
let reducedMotion = true;
let frames: FrameRequestCallback[] = [];
let follow: () => void;

function drawFrames() {
  while (frames.length > 0) frames.splice(0).forEach((frame) => frame(performance.now()));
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
    frames = [];
    reducedMotion = true;
    clientHeight = CLIENT_HEIGHT;
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => { frames = []; });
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
    expect(frames).toHaveLength(1);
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

  it('leaves a person who dragged the bar up where they are', () => {
    const { scroller, layOut } = transcriptOf(5_000);
    scroller.scrollTop = 4_000;
    layOut(5_200);
    layOut(5_400);
    expect(scroller.scrollTop).toBe(4_000);
  });
});
