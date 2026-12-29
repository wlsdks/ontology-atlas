import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { besideRow, CodeBesideWords, type CodePiece } from './CodeBesideWords';

const watching = vi.hoisted(() => ({ measure: () => undefined as void }));
const HEIGHTS = new Map<string, number>();
const PIECES: CodePiece[] = ['a', 'b'].map((key) => ({ key, lines: 500, shapes: [0, 10] }));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { constructor(measure: () => void) { watching.measure = measure; } observe() {} disconnect() {} });
  // As a browser lays it out: a row by its words, the words by their rows, and a drawn piece as tall as the row it runs into.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const of = (key: string | undefined) => HEIGHTS.get(key ?? '') ?? 0;
    const key = (this as HTMLElement).dataset.beside;
    const height = key ? of(key) : of('a') + of('b');
    return { top: 0, bottom: height, height } as DOMRect;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the code as it is when a row opens', () => {
  const screenOf = (isOpen: boolean) => (
    <CodeBesideWords pieces={PIECES} pointed={null} onPoint={() => undefined}>
      <div {...besideRow('a', isOpen)} />
      <div {...besideRow('b', false)} />
    </CodeBesideWords>
  );
  HEIGHTS.set('a', 100).set('b', 100);
  const { container, rerender } = render(screenOf(false));
  const code = () => [...container.querySelectorAll('g')].map((piece) => piece.children[1]!.getAttribute('transform'));
  act(() => watching.measure());
  const before = code();
  HEIGHTS.set('a', 400);
  rerender(screenOf(true));
  act(() => watching.measure());
  act(() => watching.measure());
  expect(code()).toEqual(before);
});
