import { hostPlatformFrom } from './host-platform';

/** Whether what runs in a terminal can go on without Atlas. A console of Windows cannot be handed over. */
export const goesOnAfterQuit = (): boolean => typeof navigator !== 'undefined' && hostPlatformFrom(navigator.userAgent) !== 'windows';
