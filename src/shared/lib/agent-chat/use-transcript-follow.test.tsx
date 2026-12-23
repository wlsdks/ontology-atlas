import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTranscriptFollow } from './use-transcript-follow';

const CLIENT_HEIGHT = 600;
let laidOut: () => void;
let frames: FrameRequestCallback[] = [];

function drawFrames() {
  while (frames.length > 0) frames.splice(0).forEach((frame) => frame(performance.now()));
}

function Transcript() {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const { jumpVisible } = useTranscriptFollow({ scrollerRef, contentRef, reducedMotion: true });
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
    clientHeight: { get: () => CLIENT_HEIGHT },
    scrollHeight: { get: () => height },
    scrollTop: { get: () => top, set: (next: number) => { top = Math.min(Math.max(0, next), height - CLIENT_HEIGHT); } },
  });
  const layOut = (next: number) => {
    height = next;
    scroller.scrollTop = top;
    act(() => {
      laidOut();
      drawFrames();
    });
  };
  layOut(scrollHeight);
  return { view, scroller, layOut };
}

describe('useTranscriptFollow', () => {
  beforeEach(() => {
    frames = [];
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

  it('leaves a person who dragged the bar up where they are', () => {
    const { scroller, layOut } = transcriptOf(5_000);
    scroller.scrollTop = 4_000;
    layOut(5_200);
    layOut(5_400);
    expect(scroller.scrollTop).toBe(4_000);
  });
});
