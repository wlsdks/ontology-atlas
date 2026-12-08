import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OntologyReadingMark } from './ontology-reading-mark';
import { READING_EDGES, READING_NODES, READING_TOUR } from './reading-constellation';

let reduced = false;
let hidden = false;
const observers: Array<{ reveal: (visible: boolean) => void; disconnect: ReturnType<typeof vi.fn> }> = [];

beforeEach(() => {
  reduced = false;
  hidden = false;
  observers.length = 0;
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.stubGlobal('matchMedia', () => ({
    get matches() { return reduced; },
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal('IntersectionObserver', class {
    disconnect = vi.fn();
    constructor(callback: IntersectionObserverCallback) {
      observers.push({
        reveal: (visible) => callback([{ isIntersecting: visible } as IntersectionObserverEntry], this as unknown as IntersectionObserver),
        disconnect: this.disconnect,
      });
    }
    observe() {}
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('OntologyReadingMark', () => {
  it('draws every concept, relation and hop of the constellation as decoration', () => {
    render(<OntologyReadingMark />);
    const mark = screen.getByTestId('ontology-reading-mark');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark.querySelectorAll('.motion-reading-node')).toHaveLength(READING_NODES.length);
    expect(mark.querySelectorAll('.motion-reading-edge')).toHaveLength(READING_EDGES.length);
    expect(mark.querySelectorAll('.motion-reading-pulse')).toHaveLength(READING_TOUR.length - 1);
    expect(new Set([...mark.querySelectorAll('[data-reading-kind]')].map((node) => node.getAttribute('data-reading-kind')))).toEqual(
      new Set(['project', 'domain', 'capability', 'element']),
    );
  });

  it('server-renders running so the loop starts before hydration', () => {
    expect(renderToString(<OntologyReadingMark />)).toContain('data-reading-motion="running"');
  });

  it('pauses off screen or in a hidden tab and resumes when seen again', () => {
    render(<OntologyReadingMark />);
    const mark = screen.getByTestId('ontology-reading-mark');
    expect(mark).toHaveAttribute('data-reading-motion', 'running');
    act(() => observers[0].reveal(false));
    expect(mark).toHaveAttribute('data-reading-motion', 'paused');
    act(() => observers[0].reveal(true));
    hidden = true;
    fireEvent(document, new Event('visibilitychange'));
    expect(mark).toHaveAttribute('data-reading-motion', 'paused');
    hidden = false;
    fireEvent(document, new Event('visibilitychange'));
    expect(mark).toHaveAttribute('data-reading-motion', 'running');
  });

  it('holds the composed still frame with one relation lit under reduced motion', () => {
    reduced = true;
    render(<OntologyReadingMark />);
    const mark = screen.getByTestId('ontology-reading-mark');
    expect(mark).toHaveAttribute('data-reading-motion', 'still');
    expect(observers).toHaveLength(0);
    expect(mark.querySelectorAll('.motion-reading-trace[data-reading-still]')).toHaveLength(1);
  });

  it('rests still where it cannot see whether it is on screen', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<OntologyReadingMark />);
    expect(screen.getByTestId('ontology-reading-mark')).toHaveAttribute('data-reading-motion', 'still');
  });

  it('stops observing when it unmounts', () => {
    const { unmount } = render(<OntologyReadingMark />);
    unmount();
    expect(observers[0].disconnect).toHaveBeenCalled();
  });
});
