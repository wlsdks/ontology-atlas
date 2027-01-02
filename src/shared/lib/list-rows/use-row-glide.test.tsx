import { render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, expect, it, vi } from 'vitest';

import { useRowGlide } from './use-row-glide';

const ROW_PX = 30;
type Row = { id: string; group?: string };
type Moved = { id: string | undefined; from: Keyframe };
const BOX_PX = 5;

const moved: Moved[] = [];
Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get(this: HTMLElement) { return [...this.parentElement!.children].indexOf(this) * ROW_PX; } });
HTMLElement.prototype.getAnimations = () => [];
Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return this.children.length * BOX_PX; } });
HTMLElement.prototype.animate = function animate(this: HTMLElement, frames) {
  moved.push({ id: this.dataset.glide ?? this.dataset.glideBox ?? this.dataset.glideStrip, from: (frames as Keyframe[])[0]! });
  return {} as Animation;
};
afterEach(() => {
  moved.length = 0;
  vi.unstubAllGlobals();
});

function List({ rows }: { rows: Row[] }) {
  const list = useRef<HTMLUListElement>(null);
  useRowGlide(list, rows.map(({ id, group }) => `${group}${id}`).join());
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

function Boxes({ boxes }: { boxes: [string, string[]][] }) {
  const list = useRef<HTMLDivElement>(null);
  useRowGlide(list, boxes.flat(2).join(), { acrossBoxes: 'red' });
  return <div ref={list}>{boxes.flatMap(([name, rows]) => [<h2 key={`${name}-name`} data-glide-strip={name} />, <ul key={name} data-glide-box={name}>{rows.map((id) => <li key={id} data-glide={id} data-glide-group={name === 'rest' ? 'rest' : 'live'} data-testid={id} />)}</ul>])}</div>;
}

it('lets the ground of a box go along with its rows, and a row pass over what lies between two boxes', () => {
  const { rerender } = render(<Boxes boxes={[['run', ['a']], ['wait', ['b', 'c']], ['rest', ['d']]]} />);
  rerender(<Boxes boxes={[['run', ['a', 'b']], ['wait', ['c']], ['rest', ['d']]]} />);
  const of = (id: string) => moved.find((each) => each.id === id)?.from;
  expect(of('run')).toEqual({ top: '0px', bottom: `${BOX_PX}px` });
  expect(of('wait')).toEqual({ top: '0px', bottom: `-${BOX_PX}px` });
  expect(of('b')).toMatchObject({ zIndex: 2, backgroundColor: 'red' });
  expect(of('c')).not.toHaveProperty('zIndex');
});

it('fades out where it stood what goes to another group, as a picture nobody can reach', () => {
  const { rerender, container, getAllByTestId } = render(<Boxes boxes={[['run', ['a']], ['wait', ['b']], ['rest', ['d']]]} />);
  rerender(<Boxes boxes={[['run', ['b']], ['wait', []], ['rest', ['a', 'd']]]} />);
  const picture = container.querySelector<HTMLElement>('[data-glide-box="run"] > [aria-hidden]')!;
  expect([picture.inert, getAllByTestId('a').length, moved.filter(({ from }) => from.opacity === 1).length]).toEqual([true, 1, 1]);
  rerender(<Boxes boxes={[['run', ['b']], ['rest', ['a', 'd']]]} />);
  expect(container.querySelectorAll('ul[aria-hidden], h2[aria-hidden]')).toHaveLength(2);
});

it('moves nothing for a person who asked for less motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} }));
  const { rerender } = render(<List rows={[{ id: 'a' }, { id: 'b' }]} />);
  rerender(<List rows={[{ id: 'b' }, { id: 'a' }]} />);
  expect(moved).toEqual([]);
});
