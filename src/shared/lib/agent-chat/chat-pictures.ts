import { useSyncExternalStore } from 'react';

import { offerAndPress } from '@/shared/lib/atlas-client/act';

/** A picture a person pasted. Rust keeps the file until Atlas ends, the page what it shows of it. */
export interface ChatPicture {
  number: number;
  file: string;
  url: string;
}

let kept: readonly ChatPicture[] = [];
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const read = () => kept;

/** What stands for a picture in the message box and in the message, in every language. */
export const markOf = (number: number) => `[Image ${number}]`;
const MARK = /\[Image (\d+)\]/g;
/** The lines at the end of a message that tell an agent which file a mark means. */
const LINES = /(?:\s*\[Image \d+\]: @"[^"\n]*")+\s*$/;
const LINE = /\[Image (\d+)\]: @"([^"\n]*)"/g;

export const holdsPictureOnly = (data: DataTransfer): boolean =>
  !data.getData('text/plain') && [...data.items].some(({ kind, type }) => kind === 'file' && type.startsWith('image/'));

const inBase64 = (picture: Blob) => new Promise<string | null>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? null);
  reader.onerror = () => resolve(null);
  reader.readAsDataURL(picture);
});

/** Keeps the pictures of a paste and answers their marks, or `null` where one could not be kept. */
export async function keepPictures(data: DataTransfer): Promise<string | null> {
  // The clipboard is empty once the paste is over, so the files are taken before the first wait.
  const files = [...data.items].flatMap((item) => (item.kind === 'file' && item.type.startsWith('image/') ? item.getAsFile() ?? [] : []));
  const marks: string[] = [];
  for (const file of files) {
    const picture = await inBase64(file);
    const pressed = picture === null ? null : await offerAndPress('talk_picture_keep', { picture });
    const became = pressed?.kind === 'ok' ? pressed.value[0] : null;
    if (became?.kind !== 'done') return null;
    const { number, file: at } = became.did;
    kept = [...kept, { number, file: at, url: URL.createObjectURL(file) }];
    listeners.forEach((listener) => listener());
    marks.push(markOf(number));
  }
  return marks.length === 0 ? null : marks.join(' ');
}

const picturesIn = (text: string, pictures: readonly ChatPicture[]) => {
  const named = new Set([...text.matchAll(MARK)].map(([, number]) => Number(number)));
  // The numbers begin again with each start of Atlas, and the files do not.
  const files = new Map([...text.matchAll(LINE)].map(([, number, file]) => [Number(number), file]));
  return pictures.filter(({ number, file }) => named.has(number) && (files.get(number) ?? file) === file);
};

/** The pictures that `text` holds a mark of. */
export function usePicturesIn(text: string): ChatPicture[] {
  return picturesIn(text, useSyncExternalStore(subscribe, read, read));
}

/** `marks` in the place of what is selected in the box, set apart from the words around them. */
export function withMarks({ value, selectionStart, selectionEnd }: HTMLTextAreaElement, marks: string): string {
  const before = value.slice(0, selectionStart);
  const after = value.slice(selectionEnd);
  return `${before}${before === '' || /\s$/.test(before) ? '' : ' '}${marks}${/^\s/.test(after) ? '' : ' '}${after}`;
}

/** `text` without the marks of a picture. */
export const withoutPicture = (text: string, number: number) => text.replaceAll(`${markOf(number)} `, '').replaceAll(markOf(number), '');

/** `text` without the marks of pictures that end with Atlas; a mark a person typed for no picture is a word of theirs. */
export const withoutPictures = (text: string) => picturesIn(text, kept).reduce((words, { number }) => withoutPicture(words, number), text);

/** What an agent is told of the pictures in a message: the file each mark means. */
export const pictureLines = (text: string): string | null =>
  picturesIn(text, kept).map(({ number, file }) => `${markOf(number)}: @"${file}"`).join('\n') || null;

/** `text` as it goes to the agent. */
export const withPictureLines = (text: string) => [text, pictureLines(text)].filter(Boolean).join('\n\n');

/** A command takes one line, so its pictures stand in it. */
export const withPicturesInLine = (text: string) =>
  picturesIn(text, kept).reduce((line, { number, file }) => line.replaceAll(markOf(number), `@"${file}"`), text);

/** What `withPictureLines` made of a text, back in the box: only its own lines go, and no word a person wrote. */
export function backInBox(text: string): string {
  const added = pictureLines(text);
  return added !== null && text.endsWith(added) ? text.slice(0, -added.length).replace(/\n\n$/, '') : text;
}

/** A message as it is shown, without the lines of its pictures. */
export const withoutPictureLines = (text: string) => text.replace(LINES, '');
