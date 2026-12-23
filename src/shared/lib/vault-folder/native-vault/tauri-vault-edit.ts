import { toErrorMessage } from '@/shared/lib/failures/error-message';

import type {
  EditErrorCode,
  EditOf,
  EditReply,
  HeadingRename,
  KeyUpdate,
  NewFileReply,
  NewNodeRequest,
  RelationRequest,
} from './vault-edit-protocol';
import { getTauriInvoke } from './tauri-vault-runtime';

/**
 * The editor's saves, made in Rust by `vault-edit`'s editor entries (`src-tauri/src/vault/edit.rs`):
 * the page names what changes, Rust reads the note, checks the version the person saw and its
 * identity, and writes. Each answer names every note it wrote, so the page can mark its own saves.
 */
export type {
  EditErrorCode,
  EditOf,
  EditReply,
  HeadingRename,
  NewFileReply,
  NewNodeRequest,
  RelationRequest,
} from './vault-edit-protocol';

/** What a frontmatter key is set to; `null` removes the key. */
export type FrontmatterUpdateValue =
  | string
  | number
  | boolean
  | string[]
  | Record<string, string | number | boolean>
  | null;

/** The updates as the command reads them: in order, a map as its members. */
export function keyUpdatesOf(updates: Readonly<Record<string, FrontmatterUpdateValue>>): KeyUpdate[] {
  return Object.entries(updates).map(([key, value]) => ({
    key,
    value:
      value !== null && typeof value === 'object' && !Array.isArray(value)
        ? Object.entries(value).map(([member, memberValue]) => ({ key: member, value: memberValue }))
        : value,
  }));
}

const EDIT_ERROR_CODES: readonly EditErrorCode[] = [
  'identity-uid',
  'identity-history',
  'identity-kind',
  'already-exists',
  'case-only-rename',
  'invalid-title',
  'edit-refused',
];

/** The code a refused save answered with, or `null` for any other failure (a conflict included). */
export function editErrorCodeOf(error: unknown): EditErrorCode | null {
  const text = toErrorMessage(error) ?? '';
  const code = text.slice(0, text.indexOf(': '));
  return EDIT_ERROR_CODES.find((known) => known === code) ?? null;
}

function invokeOrRefuse() {
  const invoke = getTauriInvoke();
  if (!invoke) throw new Error('no-runtime: the editor saves only in the installed app');
  return invoke;
}

export function editFrontmatter(
  rootPath: string,
  slug: string,
  updates: Readonly<Record<string, FrontmatterUpdateValue>>,
  options: {
    /** The version edited, or a preview, which writes nothing: the reply names the referrers and what each would get. */
    of: EditOf;
    moveReferrers?: boolean;
    relation?: RelationRequest;
    heading?: HeadingRename;
  },
): Promise<EditReply> {
  return invokeOrRefuse()<EditReply>('vault_edit_frontmatter', {
    rootPath,
    slug,
    updates: keyUpdatesOf(updates),
    of: options.of,
    moveReferrers: options.moveReferrers ?? false,
    relation: options.relation ?? null,
    heading: options.heading ?? null,
  });
}

/** `expectedText` is the text the person edited; a note that no longer holds it is refused. */
export function editBody(rootPath: string, slug: string, body: string, expectedText: string): Promise<EditReply> {
  return invokeOrRefuse()<EditReply>('vault_edit_body', { rootPath, slug, body, expectedText });
}

export function createNodeFile(rootPath: string, node: NewNodeRequest): Promise<NewFileReply> {
  return invokeOrRefuse()<NewFileReply>('vault_edit_new_file', { rootPath, node, preview: false });
}

/** The note a new node would start as, written nowhere. */
export function previewNodeFile(node: NewNodeRequest): Promise<NewFileReply> {
  return invokeOrRefuse()<NewFileReply>('vault_edit_new_file', { rootPath: null, node, preview: true });
}

export function renameNote(
  rootPath: string,
  oldSlug: string,
  newSlug: string,
  options: {
    of: EditOf;
    updates?: Readonly<Record<string, FrontmatterUpdateValue>>;
    moveReferrers?: boolean;
  },
): Promise<EditReply> {
  return invokeOrRefuse()<EditReply>('vault_edit_rename', {
    rootPath,
    oldSlug,
    newSlug,
    updates: keyUpdatesOf(options.updates ?? {}),
    of: options.of,
    moveReferrers: options.moveReferrers ?? false,
  });
}

/**
 * The editor's key edit of a text a screen holds (an unsaved draft, a document a check read); Rust
 * reads and writes no file. An identity change is refused as a save's would be.
 */
export function editText(text: string, updates: Readonly<Record<string, FrontmatterUpdateValue>>): Promise<string> {
  return invokeOrRefuse()<string>('vault_edit_text', { text, updates: keyUpdatesOf(updates) });
}

/**
 * An unsaved draft of a note that moved from `oldSlug` to `newSlug`, with what the move wrote into
 * the note itself, so the draft is again an edit of the text the file holds.
 */
export function editMovedText(
  text: string,
  oldSlug: string,
  newSlug: string,
  updates: Readonly<Record<string, FrontmatterUpdateValue>> = {},
): Promise<string> {
  return invokeOrRefuse()<string>('vault_edit_moved_text', { text, oldSlug, newSlug, updates: keyUpdatesOf(updates) });
}

/** The editor's slug of a title; with `kind`, the address a new node of that kind gets. */
export function editorSlug(title: string, kind?: string): Promise<string> {
  return invokeOrRefuse()<string>('vault_edit_slug', { title, kind: kind ?? null });
}

/**
 * `text` with its description set to `description`: the `description:` key when one is written,
 * else the first paragraph, every other byte kept. `text` itself when nothing changes.
 */
export function editDescription(text: string, description: string): Promise<string> {
  return invokeOrRefuse()<string>('vault_edit_description', { text, description });
}

/** `text` with the one line that says its evidence was checked at `commit`; `null` when it cannot take that line alone. */
export function markEvidenceChecked(text: string, commit: string): Promise<string | null> {
  return invokeOrRefuse()<string | null>('vault_edit_evidence_mark', { text, commit });
}

/** The text an agent's patch of the note `text` would leave; rejects where the write would be refused. */
export function previewPatch(
  text: string,
  updates: Readonly<Record<string, FrontmatterUpdateValue>>,
  body?: string,
): Promise<string> {
  return invokeOrRefuse()<string>('vault_edit_patch_preview', { text, updates: keyUpdatesOf(updates), body: body ?? null });
}

/**
 * `text` as it is to be saved whole at `slug` over `before` (`null` for a new note): with the note's
 * `uid:` line where it has none. Rejects a changed, malformed or claimed identity with the codes a
 * key edit is refused by.
 */
export function noteTextToSave(rootPath: string, slug: string, text: string, before: string | null, asOwnNote = false): Promise<string> {
  return invokeOrRefuse()<string>('vault_edit_check_text', { rootPath, slug, text, before, asOwnNote });
}

/**
 * Has Rust read the note a whole save just wrote and send its revision, named the app's own, so the
 * screen need not wait for the folder's watcher. The save has landed whatever this answers: without an
 * answer the watcher brings the revision, later.
 */
export async function tellNoteSaved(rootPath: string, slug: string): Promise<void> {
  try {
    await invokeOrRefuse()('vault_edit_note_saved', { rootPath, slug });
  } catch (error) {
    console.warn('[vault] the saved note is shown once the folder watcher tells of it', error);
  }
}
