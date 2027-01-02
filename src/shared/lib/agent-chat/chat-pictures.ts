import { useEffect, useSyncExternalStore } from 'react';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { call } from '@/shared/lib/atlas-client/call';

/** A picture a person pasted. Rust keeps the file for a while, the page what it shows of it. */
export interface ChatPicture {
  number: number;
  file: string;
  /** `null` once the files were deleted: its mark is no word of the person's, and means no later picture. */
  url: string | null;
}

/** Pasted since the page was loaded. */
let kept: readonly ChatPicture[] = [];
/** Of messages from before, by file. `null` while one is asked for, and for one that is gone. */
let shownAgain: ReadonlyMap<string, string | null> = new Map();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const readKept = () => kept;
const readShownAgain = () => shownAgain;
const tell = () => listeners.forEach((listener) => listener());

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
    tell();
    marks.push(markOf(number));
  }
  return marks.length === 0 ? null : marks.join(' ');
}

const numbersIn = (text: string) => new Set([...text.matchAll(MARK)].map(([, number]) => Number(number)));
/** The numbers begin again with each start of Atlas, and the files do not. */
const filesIn = (text: string) => new Map([...text.matchAll(LINE)].map(([, number, file]) => [Number(number), file!] as const));

const picturesIn = (text: string, pictures: readonly ChatPicture[]) => {
  const named = numbersIn(text);
  const files = filesIn(text);
  return pictures.filter(({ number, file }) => named.has(number) && (files.get(number) ?? file) === file);
};

const urlOf = (mediaType: string, inBase64: string) =>
  URL.createObjectURL(new Blob([Uint8Array.from(atob(inBase64), (letter) => letter.charCodeAt(0))], { type: mediaType }));

const setShownAgain = (change: (shown: Map<string, string | null>) => void) => {
  const next = new Map(shownAgain);
  change(next);
  shownAgain = next;
};

/** How many messages on the page show a file again. */
const shownBy = new Map<string, number>();
/** One after another, so that a long conversation does not ask for all of its pictures at once. */
let asking: Promise<void> = Promise.resolve();

function showAgain(file: string): void {
  shownBy.set(file, (shownBy.get(file) ?? 0) + 1);
  if (shownAgain.has(file)) return;
  setShownAgain((shown) => shown.set(file, null));
  asking = asking.then(async () => {
    const isWaitedFor = () => shownAgain.get(file) === null;
    if (!isWaitedFor()) return;
    const reply = await call('talk_picture', { file });
    if (!isWaitedFor()) return;
    if (reply.kind !== 'ok') return setShownAgain((shown) => shown.delete(file));
    if (reply.value.kind === 'gone') return;
    const url = urlOf(reply.value.mediaType, reply.value.picture);
    setShownAgain((shown) => shown.set(file, url));
    tell();
  });
}

/** A picture leaves memory with the last message that shows it. */
function showNoMore(file: string): void {
  const left = (shownBy.get(file) ?? 1) - 1;
  if (left > 0) return void shownBy.set(file, left);
  shownBy.delete(file);
  const url = shownAgain.get(file);
  setShownAgain((shown) => shown.delete(file));
  if (url) URL.revokeObjectURL(url);
}

export type ShownPicture = ChatPicture & { url: string };
const isShown = (picture: ChatPicture): picture is ShownPicture => picture.url !== null;

/**
 * The pictures that `text` holds a mark of. In a message that went out a line names the file of each, and one from
 * before this start is read again from there; in one that is still written the mark alone stands for it.
 */
export function usePicturesIn(text: string, isWritten: boolean): ShownPicture[] {
  const all = useSyncExternalStore(subscribe, readKept, readKept);
  const again = useSyncExternalStore(subscribe, readShownAgain, readShownAgain);
  useEffect(() => {
    const files = [...filesIn(text).values()].filter((file) => !kept.some((picture) => picture.file === file));
    files.forEach(showAgain);
    return () => files.forEach(showNoMore);
  }, [text]);
  const files = filesIn(text);
  const pasted = picturesIn(text, all).filter(isShown).filter(({ number }) => isWritten || files.has(number));
  const named = numbersIn(text);
  const fromBefore = [...files].flatMap(([number, file]) => {
    const url = again.get(file);
    return url && named.has(number) ? [{ number, file, url }] : [];
  });
  return fromBefore.length === 0 ? pasted : [...pasted, ...fromBefore];
}

/** The files were deleted: nothing of them is shown or named to an agent any more. */
export function forgetPictures(): void {
  const urls = [...kept.map(({ url }) => url), ...shownAgain.values()];
  kept = kept.map((picture) => ({ ...picture, url: null }));
  shownAgain = new Map();
  tell();
  urls.forEach((url) => url && URL.revokeObjectURL(url));
}

/** `marks` in the place of what is selected in the box, set apart from the words around them. */
export function withMarks({ value, selectionStart, selectionEnd }: HTMLTextAreaElement, marks: string): string {
  const before = value.slice(0, selectionStart);
  const after = value.slice(selectionEnd);
  return `${before}${before === '' || /\s$/.test(before) ? '' : ' '}${marks}${/^\s/.test(after) ? '' : ' '}${after}`;
}

/** `text` without the marks of a picture. */
export const withoutPicture = (text: string, number: number) => text.replaceAll(`${markOf(number)} `, '').replaceAll(markOf(number), '');

/** `text` without the marks of its pictures, which the next start does not know by number; a mark a person typed for no picture is a word of theirs. */
export const withoutPictures = (text: string) => picturesIn(text, kept).reduce((words, { number }) => withoutPicture(words, number), text);

const standingIn = (text: string) => picturesIn(text, kept).filter(({ url }) => url !== null);

/** What an agent is told of the pictures in a message: the file each mark means. */
export const pictureLines = (text: string): string | null =>
  standingIn(text).map(({ number, file }) => `${markOf(number)}: @"${file}"`).join('\n') || null;

/** `text` as it goes to the agent. */
export const withPictureLines = (text: string) => [text, pictureLines(text)].filter(Boolean).join('\n\n');

/** A command takes one line, so its pictures stand in it. */
export const withPicturesInLine = (text: string) =>
  standingIn(text).reduce((line, { number, file }) => line.replaceAll(markOf(number), `@"${file}"`), text);

/** What `withPictureLines` made of a text, back in the box: only its own lines go, and no word a person wrote. */
export function backInBox(text: string): string {
  const added = pictureLines(text);
  return added !== null && text.endsWith(added) ? text.slice(0, -added.length).replace(/\n\n$/, '') : text;
}

/** A message as it is shown, without the lines of its pictures. */
export const withoutPictureLines = (text: string) => text.replace(LINES, '');
