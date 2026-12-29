import { onOffPreference } from './preference-storage/on-off-preference';

/** Whether Atlas may still say that build cache piled up: until the person presses or closes that message on this computer. */
export const autoClearOffer = onOffPreference('atlas.autoClear.offer', true);
