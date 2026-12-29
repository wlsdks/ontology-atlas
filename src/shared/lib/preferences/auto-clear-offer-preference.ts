import { onOffPreference } from './preference-storage/on-off-preference';

/** Whether Atlas may still say, once on this computer, that build cache piled up and can be cleared by itself. */
export const autoClearOffer = onOffPreference('atlas.autoClear.offer', true);
