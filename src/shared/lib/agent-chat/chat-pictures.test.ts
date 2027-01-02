import { expect, it, vi } from 'vitest';

import { invokeOf } from '@/tests/helpers/fake-operations';

import { backInBox, keepPictures, withoutPictureLines, withoutPictures, withPictureLines } from './chat-pictures';
import { tellPicturesDeleted } from './pictures-deleted';

vi.hoisted(() => {
  globalThis.window = new EventTarget() as typeof window;
});
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...await original<typeof import('@tauri-apps/api/core')>(),
  Channel: class {},
  invoke: invokeOf({
    talk_picture_keep: {
      offer: () => ({ shown: null }),
      press: () => [{ kind: 'done', did: { file: '/data/picture-7.png', number: 7 } }],
    },
  }),
}));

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

it('tells no agent of a deleted picture, and leaves its mark to no later one', async () => {
  vi.stubGlobal('FileReader', class {
    result = 'data:image/png;base64,eA==';
    onload = () => {};
    readAsDataURL() {
      queueMicrotask(() => this.onload());
    }
  });
  URL.createObjectURL = () => 'blob:7';
  URL.revokeObjectURL = () => {};
  const file = new File(['x'], 'image.png', { type: 'image/png' });
  const items = [{ kind: 'file', type: 'image/png', getAsFile: () => file }];
  expect(await keepPictures({ items } as unknown as DataTransfer)).toBe('[Image 7]');
  expect(withPictureLines('Look [Image 7]')).toBe('Look [Image 7]\n\n[Image 7]: @"/data/picture-7.png"');
  tellPicturesDeleted();
  expect(withPictureLines('Look [Image 7]')).toBe('Look [Image 7]');
  expect(withoutPictures('Look [Image 7]'), 'as an unsent message is kept for the next start').toBe('Look ');
});
