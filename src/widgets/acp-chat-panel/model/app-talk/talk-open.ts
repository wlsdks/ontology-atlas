import { onOffPreference } from '@/shared/lib/preferences/preference-storage/on-off-preference';

/** Whether the app's talk stands open: one choice for every folder and screen, open until the person hides it. */
export const talkOpenPreference = onOffPreference('atlas.talk.open', true);
