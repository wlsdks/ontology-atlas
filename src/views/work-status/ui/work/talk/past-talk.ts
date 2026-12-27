import { createContext, useContext } from 'react';

const HERE = { earlier: 'earlier', gap: 'gap', gapAround: 'gapAround' } as const;
const PAST = { earlier: 'past.earlier', gap: 'past.gap', gapAround: 'past.gapAround' } as const;

/** Whether the conversation is read where no terminal of it stands. */
export const IsPastTalk = createContext(false);

/** The sentences for what is missing: they lead to the terminal only where there is one. */
export const useMissingKeys = (): typeof HERE | typeof PAST => (useContext(IsPastTalk) ? PAST : HERE);
