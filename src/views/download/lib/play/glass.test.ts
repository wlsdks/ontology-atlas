import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGlass } from './glass';
import type { Picture } from './pictures';

/** Animations a test ends by hand. */
const runs: { end: () => void }[] = [];
const waiting = new Map<string, (came: boolean) => void>();
const element = (name: string) => Object.assign(document.createElement('div'), { id: name, className: 'picture' });
const fetch = vi.fn((picture: Picture) => new Promise<HTMLElement | null>((resolve) => waiting.set(picture.file, (came) => resolve(came ? element(picture.file) : null))));
const settle = () => new Promise<void>((resolve) => { setTimeout(resolve); });
const shownIn = (host: HTMLElement) => [...host.querySelectorAll('div[id]')].map(({ id }) => id);

beforeEach(() => {
  runs.length = 0;
  waiting.clear();
  fetch.mockClear();
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
  Element.prototype.animate = () => {
    let end = () => {};
    const finished = new Promise<void>((resolve) => { end = resolve; });
    runs.push({ end });
    return { finished, cancel: () => {} } as unknown as Animation;
  };
  Element.prototype.getAnimations = () => [];
});
afterEach(() => {
  Reflect.deleteProperty(Element.prototype, 'animate');
  Reflect.deleteProperty(Element.prototype, 'getAnimations');
});

it('shows the picture that was asked for last, however late the others come', async () => {
  const host = document.createElement('div');
  const glass = createGlass(host, { fetch });
  void glass.show({ file: 'slow' });
  void glass.show({ file: 'last' });
  waiting.get('last')!(true);
  await settle();
  waiting.get('slow')!(true);
  await settle();
  expect(shownIn(host)).toEqual(['last']);
});

it('keeps what stood before until the new picture covers it', async () => {
  const host = document.createElement('div');
  const glass = createGlass(host, { fetch });
  glass.warm([{ file: 'one' }, { file: 'two' }]);
  waiting.forEach((come) => come(true));
  await glass.show({ file: 'one' });
  void glass.show({ file: 'two' }, { fadeMs: 200 });
  await settle();
  expect(shownIn(host)).toEqual(['one', 'two']);
  runs.at(-1)!.end();
  await settle();
  expect(shownIn(host)).toEqual(['two']);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('leaves the last picture when one does not come, and asks for it again', async () => {
  const host = document.createElement('div');
  const glass = createGlass(host, { fetch });
  void glass.show({ file: 'one' });
  waiting.get('one')!(true);
  await settle();
  for (const came of [false, true]) {
    void glass.show({ file: 'two' });
    waiting.get('two')!(came);
    await settle();
    expect(shownIn(host)).toEqual([came ? 'two' : 'one']);
  }
});

it('gives the page’s own first picture back when it goes', async () => {
  const host = document.createElement('div');
  const first = document.createElement('picture');
  const glass = createGlass(host, { first, fetch });
  void glass.show({ file: 'one' });
  waiting.get('one')!(true);
  await settle();
  expect(first.style.visibility).toBe('hidden');
  glass.remove();
  expect([first.style.visibility, host.childElementCount]).toEqual(['', 0]);
});

it('lifts the light from parts while one gives way to the next, since over nothing it would be white', async () => {
  const host = document.createElement('div');
  const glass = createGlass(host, { fetch });
  const canvas = host.querySelector('canvas')!;
  glass.warm([{ file: 'one' }, { file: 'two' }]);
  waiting.forEach((come) => come(true));
  await glass.show({ file: 'one' }, { isClear: true });
  expect(canvas.style.opacity).toBe('');
  void glass.show({ file: 'two' }, { fadeMs: 200, isClear: true });
  await settle();
  expect(canvas.style.opacity).toBe('0');
  runs.forEach(({ end }) => end());
  await settle();
  expect(canvas.style.opacity).toBe('');
});

it('writes a terminal over the picture before, and a later picture takes the writing away', async () => {
  const host = document.createElement('div');
  const glass = createGlass(host, { fetch });
  const writes = { box: [10, 20, 100, 200] as const, line: 20, from: 60, scrolls: 1 };
  glass.warm(['one', 'two', 'three'].map((file) => ({ file })));
  waiting.forEach((come) => come(true));
  await glass.show({ file: 'one' });
  void glass.show({ file: 'two' }, { writes });
  await settle();
  // The new picture itself waits until its last line is written.
  expect(shownIn(host)).toEqual(['one']);
  expect(host.querySelectorAll('i').length).toBeGreaterThan(0);
  void glass.show({ file: 'three' });
  await settle();
  runs.forEach(({ end }) => end());
  await settle();
  expect(shownIn(host)).toEqual(['three']);
  expect(host.querySelectorAll('i')).toHaveLength(0);
});
