import { definePreference } from '@/shared/lib/preferences/preference-storage/define-preference';

/**
 * Whether the person said Not now to search by meaning on the Wiki's home: its links then stay away.
 * The key is the one the guide wrote, so who set that aside is not asked again.
 */
export const meaningOfferSetAside = definePreference({ key: 'atlas.meaning.guide-seen', values: ['off', 'on'] as const, fallback: 'off' });
