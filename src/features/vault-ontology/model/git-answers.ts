import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { heldFolderOf, useLocalVault } from '@/entities/vault-session';
import { failureCodeOf } from '@/shared/lib/failures/failure-code';
import { isPastLook, useGitLook } from '@/shared/lib/open-vault/git-look';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { isOutdatedCode } from '@/shared/lib/open-vault/use-held-answer';
import { selectOpenVaultHandle } from '@/shared/lib/vault-folder/select-open-vault-handle';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

/** The open folder at one revision: the lists a reply's positions point into. */
type HeldFolder = NonNullable<ReturnType<typeof heldFolderOf>>;

/** `moving`: history moved under every read, as in a rebase. `unreadable`: no repository, or no Git. */
export type GitReply<Value> = { value: Value } | 'moving' | 'unreadable';

export interface GitQuestion<Value> {
  /** Names the question; screens that ask the same one share its answer. */
  key: string;
  /** Positions in the reply are `folder`'s, so the value must carry what they point at. */
  ask(at: OpenVaultIdentity, look: number, folder: HeldFolder): Promise<GitReply<Value>>;
  /** An equal answer keeps the object on screen, so nothing draws again. */
  isSame(shown: Value, next: Value): boolean;
}

export interface GitAnswer<Value> {
  /** The last answer about this folder; it stands while the next is on its way. */
  value: Value | null;
  /** `moving` and `unreadable` only while there is no value. */
  status: 'reading' | 'answered' | 'moving' | 'unreadable';
}

interface Slot {
  answer: GitAnswer<unknown>;
  /** The newest ask, out or answered; `null` when the next screen to look must ask. */
  asked: { at: OpenVaultIdentity; look: number } | null;
  /** Asks sent so far, and the newest one settled: an older reply that lands later is dropped. */
  sent: number;
  settled: number;
  listeners: Set<() => void>;
}

const NOTHING_YET: GitAnswer<never> = { value: null, status: 'reading' };
/** Documents on screen that no open folder backs: there is no Git to ask. */
const NO_FOLDER: GitAnswer<never> = { value: null, status: 'unreadable' };

/** The answers about one folder by question, kept for screens that come back to it. */
const answers = { root: null as string | null, slots: new Map<string, Slot>() };

function slotOf(root: string, key: string): Slot {
  // An answer is as large as its folder, so the last folder's go when another is asked about.
  if (answers.root !== root) {
    answers.root = root;
    answers.slots = new Map();
  }
  const held = answers.slots.get(key);
  if (held) return held;
  const slot: Slot = { answer: NOTHING_YET, asked: null, sent: 0, settled: 0, listeners: new Set() };
  answers.slots.set(key, slot);
  return slot;
}

function shownAnswer(root: string, key: string | null): GitAnswer<unknown> | undefined {
  return key !== null && answers.root === root ? answers.slots.get(key)?.answer : undefined;
}

/** Asks once per revision and look, however many screens want the answer. */
function ask<Value>(slot: Slot, question: GitQuestion<Value>, at: OpenVaultIdentity, look: number, folder: HeldFolder): void {
  if (slot.asked?.at === at && slot.asked.look === look) return;
  const asked = { at, look };
  slot.asked = asked;
  slot.sent += 1;
  const order = slot.sent;
  const askAgainLater = () => {
    if (slot.asked === asked) slot.asked = null;
  };
  const settle = (reply: GitReply<Value>) => {
    if (order < slot.settled) return;
    slot.settled = order;
    const next = answerAfter(slot.answer as GitAnswer<Value>, reply, question);
    if (next === slot.answer) return;
    slot.answer = next;
    for (const listener of slot.listeners) listener();
  };
  question.ask(at, look, folder).then(
    (reply) => {
      if (reply === 'moving') askAgainLater();
      settle(reply);
    },
    (error: unknown) => {
      askAgainLater();
      // A newer revision is on its way, and its own ask answers.
      if (isOutdatedCode(failureCodeOf(error) ?? '')) return;
      settle(slot.answer.value === null ? 'unreadable' : { value: slot.answer.value as Value });
    },
  );
}

function answerAfter<Value>(shown: GitAnswer<Value>, reply: GitReply<Value>, question: GitQuestion<Value>): GitAnswer<Value> {
  // What is shown stands while history moves; a folder Git refuses loses it.
  if (reply === 'moving') return shown.value === null ? { value: null, status: 'moving' } : shown;
  if (reply === 'unreadable') return { value: null, status: 'unreadable' };
  if (shown.value !== null && question.isSame(shown.value, reply.value)) return shown;
  return { value: reply.value, status: 'answered' };
}

/** The open folder's path on disk; `null` for none, for the bundled example and in a browser. */
export function useOpenFolderRoot(): string | null {
  const vault = useLocalVault('handle', 'status');
  const handle = selectOpenVaultHandle(vault.status, vault.handle);
  return handle ? (getTauriVaultRootPath(handle) ?? null) : null;
}

/**
 * Whether the documents on the screen are those of the folder at `rootPath`. False while another
 * folder opens: the path is already the new one's, the documents and files still the old one's.
 */
export function useIsFolderShown(rootPath: string | null): boolean {
  const { shownHandle } = useLocalVault('shownHandle');
  return shownHandle != null && getTauriVaultRootPath(shownHandle) === rootPath;
}

/**
 * What Git says of the open folder, shared by every screen that asks `question`, and asked again
 * for each revision of the folder and each look at Git (`git-look.ts`). `null` asks nothing. Keep
 * `question` the same object between renders.
 */
export function useGitAnswer<Value>(question: GitQuestion<Value> | null): GitAnswer<Value> {
  // The bundled example has no path of its own; it is dated by its files.
  const root = useOpenFolderRoot() ?? '';
  const { manifest, folderGone } = useLocalVault('manifest', 'folderGone');
  const folder = heldFolderOf(manifest);
  const look = useGitLook();
  const key = question && folder ? question.key : null;
  const at = folder?.identity ?? null;

  useEffect(() => {
    // Git refuses a folder that is not there, which would take away what it said while it was.
    if (question && folder && at && !folderGone && !isPastLook(look)) ask(slotOf(root, question.key), question, at, look, folder);
  }, [question, root, folder, at, look, folderGone]);

  const subscribe = useCallback(
    (listener: () => void) => {
      if (key === null) return () => undefined;
      const slot = slotOf(root, key);
      slot.listeners.add(listener);
      return () => slot.listeners.delete(listener);
    },
    [root, key],
  );
  const nothing = manifest && !folder ? NO_FOLDER : NOTHING_YET;
  const read = () => shownAnswer(root, key) ?? nothing;
  return useSyncExternalStore(subscribe, read, () => nothing) as GitAnswer<Value>;
}

/** Whether both maps hold equal values under the same keys. */
export function sameEntries<Value>(a: ReadonlyMap<string, Value>, b: ReadonlyMap<string, Value>, same: (a: Value, b: Value) => boolean = Object.is): boolean {
  if (a.size !== b.size) return false;
  for (const [key, value] of b) {
    const held = a.get(key);
    if (held === undefined || !same(held, value)) return false;
  }
  return true;
}

/** Test seam: forget every answer between cases. */
export function resetGitAnswers(): void {
  answers.slots = new Map();
}
