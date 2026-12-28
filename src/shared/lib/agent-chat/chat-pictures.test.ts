import { expect, it } from 'vitest';

import { backInBox, withoutPictureLines } from './chat-pictures';

const line = (number: number) => `[Image ${number}]: @"/var/T/atlas-pictures-x/picture-${number}.png"`;

it('hides the lines of the pictures at the end of a message, and no word behind an earlier one', () => {
  expect(withoutPictureLines(`Look [Image 1] and [Image 2]\n\n${line(1)}\n${line(2)}`)).toBe('Look [Image 1] and [Image 2]');
  const goesOn = `Look [Image 1]\n\n${line(1)}\n\nand delete the folder`;
  expect(withoutPictureLines(goesOn)).toBe(goesOn);
});

it('gives back a pasted line with the words after it', () => {
  const pasted = `Before\n\n${line(1)}\n\nand after`;
  expect(backInBox(pasted)).toBe(pasted);
  expect(backInBox(`Before\n\n${line(1)}`)).toBe(`Before\n\n${line(1)}`);
});
