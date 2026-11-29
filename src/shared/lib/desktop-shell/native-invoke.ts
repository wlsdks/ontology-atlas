import { invoke, isTauri } from '@tauri-apps/api/core';

/** Calls one command of the app's Rust side. */
export type NativeInvoke = <T>(command: string, args?: Record<string, unknown>) => Promise<T>;

/**
 * The app's command channel, or null where there is none: a browser, the website's prerender, or a test
 * without a bridge. `isTauri` reads `globalThis`, so this is safe to call where no `window` exists.
 */
export function nativeInvoke(): NativeInvoke | null {
  return isTauri() ? invoke : null;
}
