// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest';

import { isWhollyCovered, placeOf } from './seat-cover';

const at = (element: HTMLElement, left: number, top: number, width: number, height: number) => {
  element.getBoundingClientRect = () => new DOMRect(left, top, width, height);
  return element;
};
const add = (html: string, box: [number, number, number, number], into: Element = document.body) => {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  return at(into.appendChild(holder.firstElementChild as HTMLElement), ...box);
};
afterEach(() => document.body.replaceChildren());

it('cuts a menu and a toast out of the page, and nothing that stands beside it or is not drawn', () => {
  const area = add('<div data-area style="border-bottom-left-radius:12px"></div>', [300, 40, 900, 760]);
  const stage = add('<div></div>', [300, 80, 900, 720], area);
  add('<div data-transient-surface="anchored" style="border-bottom-left-radius:8px"></div>', [420.4, 60, 296, 300.2]);
  add('<li data-sonner-toast></li>', [1000, 740, 360, 60]);
  add('<div data-transient-surface="menu"></div>', [0, 80, 200, 200]);
  add('<div role="tooltip" style="opacity:0"></div>', [500, 200, 80, 20]);
  expect(placeOf(stage)).toEqual({
    x: 300, y: 80, width: 900, height: 720, radius: 12,
    holes: [{ x: 120, y: -20, width: 297, height: 301, radius: 8 }, { x: 700, y: 660, width: 360, height: 60, radius: 0 }],
  });
});

it('takes a picture for a dialog or a moving edge, and none for a toast', () => {
  add('<li data-sonner-toast></li>', [1000, 740, 360, 60]);
  expect(isWhollyCovered()).toBe(false);
  const edge = add('<div role="separator" data-dragging="false"></div>', [290, 0, 8, 800]);
  expect(isWhollyCovered()).toBe(false);
  edge.dataset.dragging = 'true';
  expect(isWhollyCovered()).toBe(true);
  edge.remove();
  add('<div role="dialog" aria-modal="true"></div>', [400, 200, 400, 200]);
  expect(isWhollyCovered()).toBe(true);
});

it('leaves room for a notice that hangs over the page', () => {
  const stage = add('<div></div>', [300, 80, 900, 720]);
  add('<p role="alert"></p>', [320, 90, 304, 40]);
  add('<p role="alert"></p>', [40, 90, 200, 40]);
  add('<div class="app-update-card"></div>', [784, 640, 400, 144]);
  expect(placeOf(stage).holes).toEqual([{ x: 20, y: 10, width: 304, height: 40, radius: 0 }, { x: 484, y: 560, width: 400, height: 144, radius: 0 }]);
});
