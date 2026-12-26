import type { MoruRequest } from './moru-talk';

/** The request whose card has had its time, kept outside him: he goes and comes with the panel and the screen, and the card does not come back with him. */
let seen: string | null = null;

/** An agent started again may count its requests from the start, so a key alone may name another one. */
export const requestIdOf = ({ key, openedAt }: Pick<MoruRequest, 'key' | 'openedAt'>): string => `${key}@${openedAt}`;

export const seenRequest = {
  is: (id: string) => seen === id,
  mark: (id: string) => {
    seen = id;
  },
};
