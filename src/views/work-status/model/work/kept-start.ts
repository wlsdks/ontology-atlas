import { keepUnsentWords, unsentWords } from '@/shared/lib/navigation/unsent-words';
import { parseStoredJson } from '@/shared/lib/preferences/preference-storage/browser-storage';

import type { StartBox } from './start-boxes';

const PLACE = 'start-work';

type KeptStart = Pick<StartBox, 'text' | 'takes'>;

function takesOf(stored: unknown): StartBox['takes'] {
  const { ticket, repository, project } = (stored ?? {}) as Partial<NonNullable<StartBox['takes']>>;
  return typeof ticket === 'string' && typeof repository === 'string' && typeof project === 'string' ? { ticket, repository, project } : null;
}

/** What a person wrote for a new task and did not start before Atlas ended, with the ticket it was filled from. Its other choices begin as usual. */
export function readKeptStart(): KeptStart | null {
  const stored = parseStoredJson(unsentWords(PLACE)) as Partial<KeptStart> | null | undefined;
  return typeof stored?.text === 'string' ? { text: stored.text, takes: takesOf(stored.takes) } : null;
}

export function keepStart({ text, takes }: KeptStart): void {
  keepUnsentWords(PLACE, text.trim() === '' ? '' : JSON.stringify({ text, takes }));
}
