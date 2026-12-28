import { describe, expect, it } from 'vitest';
import { project } from '../map/camera';
import { readShop } from '../map/places';
import { layoutOf, type Box, type Page, type Span } from './layout';

const shop = readShop();
const TOUCHED = ['order', 'inventory', 'support', 'payment'];
/** Half of a file's name and count under a part, and the ring of the part itself: what must stay clear. */
const RING = 22;

const pairs = (left: Span, right: Span) => ({ phone: left, free: left, stock: right, refund: right });
const SIZES: [string, Page, Parameters<typeof layoutOf>[1]][] = [
  ['wide, 1728x1085', { shape: 'wide', width: 1728, height: 1085, claim: 245, words: 415, foot: 46 }, { free: { x: 41, width: 453 }, refund: { x: 1234, width: 453 }, phone: { x: 529, width: 318 }, stock: { x: 881, width: 318 } }],
  ['wide, 1440x900 with the line for Windows', { shape: 'wide', width: 1440, height: 900, claim: 224, words: 415, foot: 46 }, { free: { x: 35, width: 377 }, refund: { x: 1028, width: 377 }, phone: { x: 441, width: 265 }, stock: { x: 734, width: 265 } }],
  ['flat, 1024x768', { shape: 'flat', width: 1024, height: 768, claim: 185, words: 332, foot: 46 }, pairs({ x: 24, width: 317 }, { x: 683, width: 317 })],
  ['flat, 1366x768', { shape: 'flat', width: 1366, height: 768, claim: 185, words: 306, foot: 46 }, pairs({ x: 24, width: 400 }, { x: 942, width: 400 })],
  ['tall, 820x1180', { shape: 'tall', width: 820, height: 1180, claim: 222, words: 391, foot: 46 }, pairs({ x: 24, width: 378 }, { x: 418, width: 378 })],
  ['tall, 820x1180 with the line for Windows', { shape: 'tall', width: 820, height: 1180, claim: 222, words: 421, foot: 46 }, pairs({ x: 24, width: 378 }, { x: 418, width: 378 })],
];

const covers = (box: Box, x: number, y: number, clear: number) => x > box.x - clear && x < box.x + box.width + clear && y > box.y - clear && y < box.y + box.height + clear;

describe.each(SIZES)('the first screen, %s', (_, page, spans) => {
  const { boxes, camera } = layoutOf(page, spans, shop);
  const terminals = Object.values(boxes);

  it('keeps every part a task touched out from under the words, the terminals and the foot', () => {
    for (const id of TOUCHED) {
      const place = shop.find(id);
      const { x, y } = project(camera, place.x, place.y)!;
      expect(terminals.some((box) => covers(box, x, y, RING)), `${id} at ${Math.round(x)}, ${Math.round(y)}`).toBe(false);
      expect(y).toBeGreaterThan(page.words + RING);
      expect(y).toBeLessThan(page.height - page.foot - RING);
    }
  });

  it('lays no terminal over another and ends each above the foot', () => {
    for (const [index, box] of terminals.entries()) {
      expect(box.y + box.height).toBeLessThanOrEqual(page.height - page.foot);
      for (const other of terminals.slice(index + 1)) {
        const isApart = box.x + box.width <= other.x || other.x + other.width <= box.x || box.y + box.height <= other.y || other.y + other.height <= box.y;
        expect(isApart).toBe(true);
      }
    }
  });
});
