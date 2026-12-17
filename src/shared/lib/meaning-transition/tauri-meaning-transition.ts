import { invoke } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';
import { parseNativeError } from '@/shared/lib/desktop-shell/native-error';

import type {
  MeaningTransitionV2,
  MeaningTransitionV2Input,
  PreparedMeaningTransition,
  VerifiedMeaningTransition,
} from './meaning-transition-protocol';

type Sha256 = `sha256:${string}`;

/** The digest every record names text by: SHA-256 of its UTF-8 bytes. */
export async function meaningTransitionTextDigest(text: string): Promise<Sha256> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return `sha256:${[...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value as Record<string, unknown>)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

/** Records cross as JSON text: their Markdown keeps the key order the page built them in. */
async function ask<T>(command: string, args: Record<string, string | undefined>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    const { code, detail } = parseNativeError(error);
    throw codedFailure(code ?? 'meaning-transition-unreadable', detail || null);
  }
}

/** A sealed, frozen record from its input; Rust seals the decision artifact when none is named. */
export async function prepareMeaningTransition(
  input: MeaningTransitionV2Input,
): Promise<{ record: MeaningTransitionV2; decisionArtifact: string }> {
  const prepared = await ask<PreparedMeaningTransition>('meaning_transition_prepare', { input: JSON.stringify(input) });
  if (prepared.status !== 'snapshot') throw codedFailure('meaning-transition-invalid', 'Meaning decision is unavailable.');
  return { record: freeze(prepared.record), decisionArtifact: prepared.decisionArtifact };
}

/** The record's Markdown and decision artifact when every digest holds. */
export function verifyMeaningTransition(record: MeaningTransitionV2): Promise<VerifiedMeaningTransition> {
  return ask('meaning_transition_verify', { record: JSON.stringify(record) });
}

/** A record read from its Markdown; with `next`, also proof that `next` links to it unchanged. */
export async function parseMeaningTransition(markdown: string, next?: MeaningTransitionV2): Promise<MeaningTransitionV2> {
  const record = await ask<MeaningTransitionV2>('meaning_transition_parse', {
    markdown, next: next === undefined ? undefined : JSON.stringify(next),
  });
  return freeze(record);
}
