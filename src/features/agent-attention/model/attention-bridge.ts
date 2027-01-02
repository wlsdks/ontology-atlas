import { call } from '@/shared/lib/atlas-client/call';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

import type { Readiness } from '../contract';
import { attention } from './attention-switches';

/** Outside the app there is nobody to ask, and no notice to send. */
export function attentionBridgeAvailable(): boolean {
  return nativeInvoke() !== null;
}

/** `absent` in a browser, or when the app cannot say. */
export type AttentionReadiness = { kind: 'absent' } | { kind: 'ready'; readiness: Readiness };

export async function readAttentionReadiness(): Promise<AttentionReadiness> {
  if (!attentionBridgeAvailable()) return { kind: 'absent' };
  const reply = await call('attention_readiness', {});
  return reply.kind === 'ok' ? { kind: 'ready', readiness: reply.value } : { kind: 'absent' };
}

/** Whether the system was handed the notification; whether it shows it is the system's choice. */
export async function sendNotification(title: string, body: string): Promise<boolean> {
  return attentionBridgeAvailable() && (await call('attention_notify', { title, body, sounds: attention.sound.read() })).kind === 'ok';
}

/** A waiting agent asks until the person returns; the other moments ask once. */
export async function requestWindowAttention(isWaiting: boolean): Promise<boolean> {
  return attentionBridgeAvailable() && (await call('attention_request', { isWaiting })).kind === 'ok';
}

/** The native window's own answer; an unknown answer counts as focused, so nothing fires on a guess. */
export async function windowFocused(): Promise<boolean> {
  if (!attentionBridgeAvailable()) return true;
  const reply = await call('attention_window_focused', {});
  return reply.kind === 'ok' ? reply.value : true;
}
