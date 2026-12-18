import type { VaultDoc, VaultDocDetail, VaultOntologyDerivation } from '@/entities/docs-vault';
import type { FolderMirror } from '@/entities/vault-session/model/held-folder/folder-mirror';
import type { FolderContents } from '@/shared/lib/open-vault/open-vault-protocol';
import type { VaultMapSummary } from '@/shared/lib/open-vault/tree-facts-protocol';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';

import { readRepositoryFolderFiles } from '../../scripts/design/look/open-folder-program.mjs';
import { askServeProgram } from '../../scripts/design/look/source-text-program.mjs';
import { buildMarkdown } from '../../scripts/lib/frontmatter-codec.mjs';
import { heldFolderThroughRust, type FolderThroughRust } from './held-folder-through-rust';

/** A folder of the repository, opened by the app's own Rust code: what the screens hold of it. */
export async function repositoryFolder(relative: string): Promise<FolderMirror> {
  const files = readRepositoryFolderFiles(relative);
  const opened = await heldFolderThroughRust(
    Object.fromEntries(files.map(({ relativePath, mtimeMs, content }) => [relativePath, { content: content!, mtimeMs }])),
    relative.split('/').at(-1),
  );
  return opened.mirror;
}

/** The storefront sample's concepts and relations, as the app holds them. */
export async function storefrontOntology(): Promise<VaultOntologyDerivation> {
  return (await repositoryFolder('samples/storefront')).ontology;
}

/** The repository's own ontology (`docs/ontology`), as the app holds it. */
export async function repositoryOntology(): Promise<VaultOntologyDerivation> {
  return (await repositoryFolder('docs/ontology')).ontology;
}

export type WrittenNote = Pick<VaultDoc, 'slug' | 'frontmatter'> & { title?: string; body?: string };

/** A note of `doc`'s frontmatter at its slug; a title the frontmatter lacks is written as its heading. */
function noteOfDoc({ slug, frontmatter, title, body = '' }: WrittenNote): [string, string] {
  const heading = title && typeof frontmatter.title !== 'string' ? `# ${title}\n\n` : '';
  return [`${slug}.md`, Object.keys(frontmatter).length > 0 ? buildMarkdown({ frontmatter, body: heading + body }) : heading + body];
}

/** A folder of notes with the frontmatter `docs` carry, as the app holds it. */
export async function folderOfDocs(docs: readonly WrittenNote[]): Promise<FolderMirror> {
  return (await heldFolderThroughRust(Object.fromEntries(docs.map(noteOfDoc)))).mirror;
}

/** What a folder of `docs` holds, as Rust counts it, in the place a screen reads it from. */
export async function countedFolder(...docs: WrittenNote[]): Promise<{ contents: FolderContents }> {
  return { contents: contentsOfFolder((await folderOfDocs(docs)).manifest) };
}

/** The record of its last map the app keeps for a folder of `docs`, as Rust packs it. */
export async function mapSummaryOf(docs: readonly WrittenNote[]): Promise<VaultMapSummary> {
  const { identity: at } = await heldFolderThroughRust(Object.fromEntries(docs.map(noteOfDoc)));
  const answered = await askServeProgram({ command: 'open_vault_tree_facts', at, question: { list: 'map-summary' } });
  if ('error' in answered) throw new Error(String(answered.error));
  return (answered.ok as { summary: VaultMapSummary }).summary;
}

/** The headings, opening and word count of a note whose body is `body`, as its outline and cards ask for them. */
export async function noteDetailOf(body: string): Promise<VaultDocDetail> {
  const { identity: at } = await heldFolderThroughRust({ 'note.md': body });
  const answered = await askServeProgram({ command: 'open_vault_validation', at, ask: { type: 'noteDetails', slugs: ['note'] } });
  if ('error' in answered) throw new Error(String(answered.error));
  return (answered.ok as { notes: VaultDocDetail[] }).notes[0]!;
}

/** One folder of written notes over its saves: each call saves the folder as `docs` and answers with what it holds then. */
export function savedFolderOfDocs(): (docs: readonly WrittenNote[]) => Promise<FolderMirror> {
  let folder: FolderThroughRust | null = null;
  let held = new Map<string, string>();
  let mtimeMs = 1_760_000_000_000;
  return async (docs) => {
    const next = new Map(docs.map(noteOfDoc));
    if (!folder) folder = await heldFolderThroughRust(Object.fromEntries(next));
    else {
      const saved = [...next].filter(([path, text]) => held.get(path) !== text);
      const gone = [...held.keys()].filter((path) => !next.has(path));
      await folder.save(Object.fromEntries([
        ...saved.map(([path, content]) => [path, { content, mtimeMs: (mtimeMs += 1000) }] as const),
        ...gone.map((path) => [path, null] as const),
      ]));
    }
    held = next;
    return folder.mirror;
  };
}
