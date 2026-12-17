import type { VaultDoc } from '@/entities/docs-vault';
import type { OpenVaultRevisionState } from '@/features/vault-ontology';
import { encodeOpenVaultSnapshot } from '@/shared/lib/open-vault/encode-snapshot';
import type { GraphSnapshot, QuestionDeskReply, QuestionDeskRequest } from '@/shared/lib/open-vault/open-vault-protocol';

import { answerNameSearch } from '../../scripts/design/look/search-program.mjs';

/** A file as the folder holds it now: its text and its time in whole milliseconds. */
export interface DeskFile {
  text: string;
  mtimeMs: number;
}

/** The documents a Library lists, as the snapshot carries them (`graphSnapshotOf`'s document half). */
function snapshotOf(docs: readonly VaultDoc[]): GraphSnapshot {
  return {
    nodeIds: [],
    nodeKinds: [],
    nodeNames: [],
    nodeSummaries: [],
    nodeProjects: [],
    projectIds: [],
    documentKinds: docs.map(() => 'other'),
    documentSlugs: docs.map((doc) => doc.slug),
    documentPaths: docs.map((doc) => doc.path),
    documentNames: docs.map((doc) => [doc.title]),
    documentSummaries: docs.map(() => ''),
    documentTags: docs.map((doc) => doc.tags),
    projects: [],
  };
}

const base64Of = (text: string) => Buffer.from(text, 'utf8').toString('base64');

/** The revision a desk reads when Rust holds `docs`, as `useOpenVaultRevisionState` gives it. */
export function revisionStateOf(docs: readonly VaultDoc[]): OpenVaultRevisionState {
  return {
    status: 'acknowledged',
    revision: { identity: { openId: 1, revision: 1 }, renew: async () => false, nodes: [], documents: docs, projects: [] },
  };
}

/**
 * The question desk answered by the app's own Rust code (`site-data serve`) over a snapshot of
 * `docs`, the request carrying every file of `files`, as the app would read it from the folder.
 */
export async function askDeskThroughRust(
  docs: readonly VaultDoc[],
  files: Readonly<Record<string, DeskFile>>,
  request: QuestionDeskRequest,
): Promise<QuestionDeskReply> {
  const bytes = Buffer.from(encodeOpenVaultSnapshot(0, snapshotOf(docs))).toString('base64');
  const held = await answerNameSearch({ command: 'open_vault_snapshot', bytes });
  if ('error' in held) throw new Error(held.error);
  const { snapshot } = held.ok as { snapshot: number };
  const carried = Object.fromEntries(
    Object.entries(files).map(([path, file]) => [path, { mtimeMs: file.mtimeMs, bytes: base64Of(file.text) }]),
  );
  const answered = await answerNameSearch({ command: 'open_vault_question_desk', snapshot, request, files: carried });
  // A command fails with its code, as the native bridge delivers it.
  if ('error' in answered) throw answered.error;
  return answered.ok as QuestionDeskReply;
}
