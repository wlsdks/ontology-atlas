import type {
  EditErrorCode,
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
  EditReply,
  HeadingRename,
  NewFileReply,
  NewNodeRequest,
  ReferrerOutcome,
  RelationRequest,
  RelationSide,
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
  'already-exists',
  'case-only-rename',
  'invalid-title',
  'edit-refused',
];

/** The code a refused save answered with, or `null` for any other failure (a conflict included). */
export function editErrorCodeOf(error: unknown): EditErrorCode | null {
  const text = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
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
    expectedModifiedMs?: number;
    moveReferrers?: boolean;
    relation?: RelationRequest;
    heading?: HeadingRename;
    /** Plans and writes nothing: the reply names the referrers and what each would get. */
    preview?: boolean;
  } = {},
): Promise<EditReply> {
  return invokeOrRefuse()<EditReply>('vault_edit_frontmatter', {
    rootPath,
    slug,
    updates: keyUpdatesOf(updates),
    expectedModifiedMs: options.expectedModifiedMs ?? null,
    moveReferrers: options.moveReferrers ?? false,
    relation: options.relation ?? null,
    heading: options.heading ?? null,
    preview: options.preview ?? false,
  });
}

/** `expectedText` is the text the person edited; a note that no longer holds it is refused. */
export function editBody(rootPath: string, slug: string, body: string, expectedText?: string): Promise<EditReply> {
  return invokeOrRefuse()<EditReply>('vault_edit_body', { rootPath, slug, body, expectedText: expectedText ?? null });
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
    updates?: Readonly<Record<string, FrontmatterUpdateValue>>;
    expectedModifiedMs?: number;
    moveReferrers?: boolean;
    preview?: boolean;
  } = {},
): Promise<EditReply> {
  return invokeOrRefuse()<EditReply>('vault_edit_rename', {
    rootPath,
    oldSlug,
    newSlug,
    updates: keyUpdatesOf(options.updates ?? {}),
    expectedModifiedMs: options.expectedModifiedMs ?? null,
    moveReferrers: options.moveReferrers ?? false,
    preview: options.preview ?? false,
  });
}

/**
 * The editor's key edit of a text a screen holds (an unsaved draft, a document a check read); Rust
 * reads and writes no file. An identity change is refused as a save's would be.
 */
export function editText(text: string, updates: Readonly<Record<string, FrontmatterUpdateValue>>): Promise<string> {
  return invokeOrRefuse()<string>('vault_edit_text', { text, updates: keyUpdatesOf(updates) });
}

/** The editor's slug of a title; with `kind`, the address a new node of that kind gets. */
export function editorSlug(title: string, kind?: string): Promise<string> {
  return invokeOrRefuse()<string>('vault_edit_slug', { title, kind: kind ?? null });
}
