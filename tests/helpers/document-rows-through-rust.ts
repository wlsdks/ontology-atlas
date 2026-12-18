import type { VaultDoc } from '@/entities/docs-vault';
import type { OpenVaultRevisionState } from '@/features/vault-ontology';
import type { RankDocumentsRequest } from '@/shared/lib/open-vault/open-vault-protocol';
import { heldFolderThroughRust } from '@/tests/helpers/held-folder-through-rust';
import { installInvoke, type TauriApiMock } from '@/tests/helpers/tauri-invoke-calls';

import { answerNameSearch } from '../../scripts/design/look/search-program.mjs';

/** A note whose frontmatter gives the document `doc`'s title, tags and description, then `body`. */
export function noteOf(doc: VaultDoc, body = ''): string {
  const lines = [`title: ${JSON.stringify(doc.title)}`];
  if (doc.tags.length > 0) lines.push(`tags: [${doc.tags.map((tag) => JSON.stringify(tag)).join(', ')}]`);
  if (doc.description) lines.push(`description: ${JSON.stringify(doc.description)}`);
  return `---\n${lines.join('\n')}\n---\n\n${body}`;
}

/**
 * Answers the documents palette with the app's own Rust code (`site-data serve`): a folder of
 * `docs`, each with its text from `files` by path, is opened and held there, and each ranking
 * carries the text of the files it names, as the app would read them. Resolves with the revision
 * state a palette reads, its documents in the order Rust holds them.
 */
export async function documentRowsThroughRust(
  api: TauriApiMock,
  docs: readonly VaultDoc[],
  files: Readonly<Record<string, string>> = {},
): Promise<OpenVaultRevisionState> {
  const folder = await heldFolderThroughRust(Object.fromEntries(docs.map((doc) => [doc.path, noteOf(doc, files[doc.path])])));
  const held = folder.mirror.manifest.docs;
  const snapshot = folder.names;
  if (snapshot === null) throw new Error('Rust told no names for the folder');
  installInvoke(api, async ({ command, args }) => {
    const { request } = args as { request: RankDocumentsRequest };
    const carried = Object.fromEntries(
      (request.bodies?.documents ?? []).flatMap((position) => {
        const path = held[position]?.path ?? '';
        return path in files ? [[String(position), noteOf(held[position]!, files[path])]] : [];
      }),
    );
    const answered = await answerNameSearch({ command, snapshot, request, files: carried });
    if ('error' in answered) throw answered.error;
    return answered.ok;
  });
  return {
    status: 'acknowledged',
    revision: { identity: folder.identity, renew: async () => false, nodes: [], documents: held, projects: [] },
  };
}
