import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';
import { MEANING_GUIDE_SEEN_KEY } from '@/shared/lib/preferences/first-run-seen';

/** Whether the person said Not now to search by meaning on the question desk: its links then stay away. */
export const meaningOfferSetAside = definePreference({ key: MEANING_GUIDE_SEEN_KEY, values: ['off', 'on'] as const, fallback: 'off' });
