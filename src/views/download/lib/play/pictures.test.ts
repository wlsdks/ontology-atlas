import { expect, it } from 'vitest';
import { cutFrom, isSamePicture, pictureOf } from './pictures';

const places = { differs: { 'wide-begins': { from: 'wide-start', box: [10, 20, 300, 40] as const }, 'wide-cancelled': { from: 'wide-branches' } } };

it('draws a moment whole, or as another one with a part over it', () => {
  expect(pictureOf('wide-start', places, 'ko')).toEqual({ file: '/gateway/overview/wide-start.ko.webp' });
  expect(pictureOf('wide-begins', places, 'ja')).toEqual({ file: '/gateway/overview/wide-start.en.webp', over: { file: '/gateway/overview/wide-begins.en.webp', box: [10, 20, 300, 40] } });
});

it('knows a moment that looks like another one for the same picture', () => {
  expect(isSamePicture(pictureOf('wide-cancelled', places, 'en'), pictureOf('wide-branches', places, 'en'))).toBe(true);
  expect(isSamePicture(pictureOf('wide-begins', places, 'en'), pictureOf('wide-start', places, 'en'))).toBe(false);
});

it('cuts a piece out of both layers from the piece’s own corner', () => {
  expect(cutFrom(pictureOf('wide-begins', places, 'en'), 1488, [5, 50, 100, 30])).toMatchObject({
    backgroundImage: 'url("/gateway/overview/wide-begins.en.webp"), url("/gateway/overview/wide-start.en.webp")',
    backgroundPosition: 'calc(5 * var(--u)) calc(-30 * var(--u)), calc(-5 * var(--u)) calc(-50 * var(--u))',
  });
});
