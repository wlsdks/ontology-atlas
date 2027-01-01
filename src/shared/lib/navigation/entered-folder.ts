import { readArrivalMemory, writeArrivalMemory } from './route-arrival-memory-store';

const KEY = 'entered-folder';

/** Remembers the folder a screen beside the map was shown in: from there on the map is a place the person goes to. */
export function rememberEnteredFolder(folder: string): void {
  writeArrivalMemory(KEY, folder);
}

export const isEnteredFolder = (folder: string): boolean => readArrivalMemory<string>(KEY) === folder;
