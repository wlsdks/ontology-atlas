import { hostPlatformFrom } from '@/shared/lib/desktop-shell/host-platform';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/** Whether tasks can start here at all: in the app, and not on Windows yet. */
export const startsTasks = (): boolean => nativeInvoke() !== null && hostPlatformFrom(navigator.userAgent) !== 'windows';
