/** The pictures of messages from before this start of Atlas, read again from their files. Loaded with the first such message. */
import { useEffect, useSyncExternalStore, type ReactNode } from 'react';

import { onPicturesDeleted } from '@/shared/lib/agent-chat/pictures-deleted';
import { call } from '@/shared/lib/atlas-client/call';

/** By file; `null` while one is asked for, and for one that is gone. */
let addresses: ReadonlyMap<string, string | null> = new Map();
/** How many messages on the page show a file. */
const shownBy = new Map<string, number>();
/** One after another, so that a long conversation does not ask for all of its pictures at once. */
let asking: Promise<void> = Promise.resolve();

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const readAddresses = () => addresses;
const setAddresses = (change: (next: Map<string, string | null>) => void) => {
  const next = new Map(addresses);
  change(next);
  addresses = next;
};
const letGo = (url: string | null | undefined) => void (url && URL.revokeObjectURL(url));

const addressOf = (mediaType: string, inBase64: string) =>
  URL.createObjectURL(new Blob([Uint8Array.from(atob(inBase64), (letter) => letter.charCodeAt(0))], { type: mediaType }));

function show(file: string): void {
  shownBy.set(file, (shownBy.get(file) ?? 0) + 1);
  if (addresses.has(file)) return;
  setAddresses((next) => next.set(file, null));
  asking = asking.then(async () => {
    const isWaitedFor = () => addresses.get(file) === null;
    if (!isWaitedFor()) return;
    const reply = await call('talk_picture', { file });
    if (!isWaitedFor()) return;
    if (reply.kind !== 'ok') return setAddresses((next) => next.delete(file));
    if (reply.value.kind === 'gone') return;
    const url = addressOf(reply.value.mediaType, reply.value.picture);
    setAddresses((next) => next.set(file, url));
    listeners.forEach((listener) => listener());
  });
}

/** A picture leaves memory with the last message that shows it. */
function showNoMore(file: string): void {
  const left = (shownBy.get(file) ?? 1) - 1;
  if (left > 0) return void shownBy.set(file, left);
  shownBy.delete(file);
  const url = addresses.get(file);
  setAddresses((next) => next.delete(file));
  letGo(url);
}

onPicturesDeleted(() => {
  const urls = [...addresses.values()];
  addresses = new Map();
  listeners.forEach((listener) => listener());
  urls.forEach(letGo);
});

export interface EarlierPicture {
  number: number;
  file: string;
}

/** `children` draws those that were read so far. */
export function EarlierPictures({ pictures, children }: { pictures: readonly EarlierPicture[]; children: (shown: (EarlierPicture & { url: string })[]) => ReactNode }) {
  const read = useSyncExternalStore(subscribe, readAddresses, readAddresses);
  const named = pictures.map(({ file }) => file).join('\n');
  useEffect(() => {
    const files = named.split('\n');
    files.forEach(show);
    return () => files.forEach(showNoMore);
  }, [named]);
  return children(pictures.flatMap((picture) => {
    const url = read.get(picture.file);
    return url ? [{ ...picture, url }] : [];
  }));
}
