import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/**
 * The app's attention commands (`agent_attention` in `src-tauri/src/lib.rs`). Every call answers
 * without throwing: in a browser there is no bridge, and a missing plugin or a refused call is a
 * state the settings row explains, never an error the page shows.
 */

export type AttentionPlatform = 'macos' | 'windows' | 'linux';

/** `unavailable`: no installed app, or the system notification part did not load. */
export type NotificationPermission = 'granted' | 'denied' | 'prompt' | 'unavailable';

export interface AttentionReadiness {
  platform: AttentionPlatform;
  notifications: NotificationPermission;
}

const PLATFORMS: ReadonlySet<string> = new Set<AttentionPlatform>(['macos', 'windows', 'linux']);
const PERMISSIONS: ReadonlySet<string> = new Set<NotificationPermission>(['granted', 'denied', 'prompt', 'unavailable']);

function permissionOf(value: unknown): NotificationPermission {
  return typeof value === 'string' && PERMISSIONS.has(value) ? (value as NotificationPermission) : 'unavailable';
}

export function attentionBridgeAvailable(): boolean {
  return nativeInvoke() !== null;
}

/** Null without the installed app. */
export async function readAttentionReadiness(): Promise<AttentionReadiness | null> {
  const invoke = nativeInvoke();
  if (!invoke) return null;
  try {
    const answer = await invoke<{ platform?: unknown; notifications?: unknown }>('attention_readiness');
    const platform = typeof answer?.platform === 'string' && PLATFORMS.has(answer.platform)
      ? (answer.platform as AttentionPlatform)
      : 'macos';
    return { platform, notifications: permissionOf(answer?.notifications) };
  } catch {
    return null;
  }
}

/** Only from the person's own press: turning system notifications on, or Send a test. */
export async function allowNotifications(): Promise<NotificationPermission> {
  const invoke = nativeInvoke();
  if (!invoke) return 'unavailable';
  try {
    return permissionOf(await invoke<unknown>('attention_allow_notifications'));
  } catch {
    return 'unavailable';
  }
}

/** Whether the system took the notification; what it then shows is the system's choice. */
export async function sendNotification(title: string, body: string): Promise<boolean> {
  const invoke = nativeInvoke();
  if (!invoke) return false;
  try {
    await invoke<void>('attention_notify', { title, body });
    return true;
  } catch {
    return false;
  }
}

/** A waiting agent asks until the person returns; the other moments ask once. */
export async function requestWindowAttention(waiting: boolean): Promise<boolean> {
  const invoke = nativeInvoke();
  if (!invoke) return false;
  try {
    await invoke<void>('attention_request', { waiting });
    return true;
  } catch {
    return false;
  }
}

/** The native window's own answer; an unknown answer counts as focused, so nothing fires on a guess. */
export async function windowFocused(): Promise<boolean> {
  const invoke = nativeInvoke();
  if (!invoke) return true;
  try {
    return (await invoke<unknown>('attention_window_focused')) === true;
  } catch {
    return true;
  }
}
