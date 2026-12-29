import { useSyncExternalStore } from 'react';

import { readStoredText, writeStoredText } from '@/shared/lib/preferences/preference-storage/browser-storage';

/**
 * Claude Code takes `opus` for its newest Opus and lists no versions, so which one that is can only be
 * told from the sessions that ran on this computer: of each kind the newest seen, such as `opus` `5.6`.
 */
const STORED_AS = 'ontology-atlas:claude-versions-seen:v1';
const MODEL_ID = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/;

type Versions = Readonly<Record<string, string>>;

const NONE: Versions = {};
let held: Versions | null = null;
const listeners = new Set<() => void>();

function stored(): Versions {
  try {
    const told: unknown = JSON.parse(readStoredText(STORED_AS) ?? '{}');
    if (told === null || typeof told !== 'object') return NONE;
    return Object.fromEntries(Object.entries(told).filter(([kind, version]) => /^[a-z]+$/.test(kind) && typeof version === 'string' && /^\d{1,2}(\.\d{1,2})?$/.test(version)));
  } catch {
    return NONE;
  }
}

const read = (): Versions => (held ??= stored());

function isNewer(version: string, than: string | undefined): boolean {
  if (than === undefined) return true;
  const [major = 0, minor = 0] = version.split('.').map(Number);
  const [heldMajor = 0, heldMinor = 0] = than.split('.').map(Number);
  return major === heldMajor ? minor > heldMinor : major > heldMajor;
}

export const claudeVersions = {
  read,
  /** `model` as a session names it, such as `claude-opus-5-6`; anything else is passed over. */
  note(model: string | null | undefined): void {
    const [, kind, major, minor] = MODEL_ID.exec(model ?? '') ?? [];
    if (kind === undefined || major === undefined) return;
    const version = minor === undefined ? major : `${major}.${minor}`;
    if (!isNewer(version, read()[kind])) return;
    held = { ...read(), [kind]: version };
    writeStoredText(STORED_AS, JSON.stringify(held));
    listeners.forEach((listener) => listener());
  },
  forget(): void {
    held = NONE;
  },
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useClaudeVersions = (): Versions => useSyncExternalStore(subscribe, read, () => NONE);
