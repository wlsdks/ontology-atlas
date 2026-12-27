import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/** Whether tasks can start here at all: in the app alone. */
export const startsTasks = (): boolean => nativeInvoke() !== null;
