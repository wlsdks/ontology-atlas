import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/**
 * The app's attention commands (`src-tauri/src/agent_attention.rs`). Every call answers without
 * throwing: in a browser there is no bridge, and a missing plugin or a refused call is a state the
 * settings row explains, never an error the page shows. The app cannot read the system's
 * notification permission, so none is claimed here.
 */

export type AttentionPlatform = 'macos' | 'windows' | 'linux';

/** `unavailable`: the system notification part did not load. Whether a banner shows is the system's setting. */
export type NotificationSupport = 'available' | 'unavailable';

export interface AttentionReadiness {
  platform: AttentionPlatform;
  notifications: NotificationSupport;
}

const PLATFORMS: ReadonlySet<string> = new Set<AttentionPlatform>(['macos', 'windows', 'linux']);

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
    return { platform, notifications: answer?.notifications === 'available' ? 'available' : 'unavailable' };
  } catch {
    return null;
  }
}

/** Whether the system was handed the notification; whether it shows it is the system's choice. */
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
