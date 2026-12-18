import type { VaultDoc } from '@/entities/docs-vault';
import type { OpenVaultRevisionState } from '@/features/vault-ontology';
import type { QuestionDeskReply, QuestionDeskRequest } from '@/shared/lib/open-vault/open-vault-protocol';
import { noteOf } from '@/tests/helpers/document-rows-through-rust';
import { heldFolderThroughRust, type HeldFile } from '@/tests/helpers/held-folder-through-rust';

import { answerNameSearch } from '../../scripts/design/look/search-program.mjs';

/** A file as the folder holds it now: its text and its time in whole milliseconds. */
export interface DeskFile {
  text: string;
  mtimeMs: number;
}

const base64Of = (text: string) => Buffer.from(text, 'utf8').toString('base64');

/** The revision a desk reads when Rust holds `docs`, as `useOpenVaultRevisionState` gives it. */
export function revisionStateOf(docs: readonly VaultDoc[]): OpenVaultRevisionState {
  return {
    status: 'acknowledged',
    revision: { identity: { openId: 1, revision: 1 }, renew: async () => false, nodes: [], documents: docs, projects: [] },
  };
}

/** One bit per document, lowest bit first, as base64: the request's `pages` and `read`. */
function bitsOf(mask: string | undefined, count: number): boolean[] {
  const bytes = mask === undefined ? null : Buffer.from(mask, 'base64');
  return Array.from({ length: count }, (_, at) => (bytes ? ((bytes[at >> 3] ?? 0) & (1 << (at & 7))) !== 0 : true));
}

function maskOf(bits: readonly boolean[]): string {
  const bytes = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((bit, at) => {
    if (bit) bytes[at >> 3]! |= 1 << (at & 7);
  });
  return Buffer.from(bytes).toString('base64');
}

/**
 * The question desk answered by the app's own Rust code (`site-data serve`): a folder of `files`,
 * and of `docs` that have no file there, is opened and held, and the request carries every file,
 * as the app would read it from the folder. The request names pages by their place in `docs`;
 * they are renamed to the places Rust holds them at.
 */
export async function askDeskThroughRust(
  docs: readonly VaultDoc[],
  files: Readonly<Record<string, DeskFile>>,
  request: QuestionDeskRequest,
): Promise<QuestionDeskReply> {
  const folderFiles: Record<string, HeldFile> = {};
  for (const doc of docs) folderFiles[doc.path] = { content: noteOf(doc), mtimeMs: 1 };
  for (const [path, file] of Object.entries(files)) folderFiles[path] = { content: file.text, mtimeMs: file.mtimeMs };
  const folder = await heldFolderThroughRust(folderFiles);
  if (folder.names === null) throw new Error('Rust told no names for the folder');
  const held = folder.mirror.manifest.docs;
  const placeOf = new Map(held.map((doc, at) => [doc.slug, at]));
  const remapped = (mask: string | undefined) => {
    const asked = bitsOf(mask, docs.length);
    const bits = held.map(() => false);
    docs.forEach((doc, at) => {
      const place = placeOf.get(doc.slug);
      if (asked[at] && place !== undefined) bits[place] = true;
    });
    return maskOf(bits);
  };
  const carried = Object.fromEntries(
    Object.entries(files).map(([path, file]) => [path, { mtimeMs: file.mtimeMs, bytes: base64Of(file.text) }]),
  );
  const asked: QuestionDeskRequest = {
    ...request,
    pages: remapped(request.pages),
    ...(request.read !== undefined ? { read: remapped(request.read) } : {}),
  };
  const answered = await answerNameSearch({ command: 'open_vault_question_desk', snapshot: folder.names, request: asked, files: carried });
  // A command fails with its code, as the native bridge delivers it.
  if ('error' in answered) throw answered.error;
  return answered.ok as QuestionDeskReply;
}
