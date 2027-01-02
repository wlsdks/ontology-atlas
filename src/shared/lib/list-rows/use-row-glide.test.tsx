import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { useRowGlide } from './use-row-glide';

const ROW_PX = 30;
type Row = { id: string; group?: string };
type Moved = { id: string | undefined; from: Keyframe };

const moved: Moved[] = [];
Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get(this: HTMLElement) { return [...this.parentElement!.children].indexOf(this) * ROW_PX; } });
HTMLElement.prototype.getAnimations = () => [];
HTMLElement.prototype.animate = function animate(this: HTMLElement, frames) {
  moved.push({ id: this.dataset.glide, from: (frames as Keyframe[])[0]! });
  return {} as Animation;
};
afterEach(() => {
  moved.length = 0;
  vi.unstubAllGlobals();
});

function List({ rows, fades }: { rows: Row[]; fades?: boolean }) {
  const list = useRef<HTMLUListElement>(null);
  useRowGlide(list, rows.map(({ id, group }) => `${group}${id}`).join(), { fades });
  return <ul ref={list}>{rows.map(({ id, group }) => <li key={id} data-glide={id} data-glide-group={group} />)}</ul>;
}

it('glides each row that stays from where it stood, and leaves a new one alone', () => {
  const { rerender } = render(<List rows={[{ id: 'a' }, { id: 'b' }]} />);
  expect(moved).toEqual([]);
  rerender(<List rows={[{ id: 'new' }, { id: 'b' }, { id: 'a' }]} />);
  expect(moved).toEqual([{ id: 'a', from: { translate: '0 -60px' } }]);
});

it('fades a row in where another group has it now, instead of drawing it across the list', () => {
  const { rerender } = render(<List rows={[{ id: 'a', group: 'open' }, { id: 'b', group: 'open' }]} />);
  rerender(<List rows={[{ id: 'b', group: 'open' }, { id: 'a', group: 'merged' }]} />);
  expect(moved).toEqual([{ id: 'b', from: { translate: '0 30px' } }, { id: 'a', from: { opacity: 0 } }]);
});

it('fades what is new in and what left out where it stood, for a list that asks for it', () => {
  const { rerender, container } = render(<List fades rows={[{ id: 'a' }, { id: 'b' }]} />);
  rerender(<List fades rows={[{ id: 'b' }, { id: 'new' }]} />);
  expect(moved).toEqual([{ id: 'b', from: { translate: '0 30px' } }, { id: 'new', from: { opacity: 0 } }, { id: undefined, from: { opacity: 1 } }]);
  const gone = container.querySelector<HTMLElement>('li[aria-hidden]')!;
  expect([gone.style.top, gone.inert]).toEqual(['0px', true]);
});

it('moves nothing for a person who asked for less motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
  const { rerender } = render(<List rows={[{ id: 'a' }, { id: 'b' }]} />);
  rerender(<List rows={[{ id: 'b' }, { id: 'a' }]} />);
  expect(moved).toEqual([]);
});
