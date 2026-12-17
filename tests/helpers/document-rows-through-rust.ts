import type { VaultDoc } from '@/entities/docs-vault';
import type { OpenVaultRevisionState } from '@/features/vault-ontology';
import { encodeOpenVaultSnapshot } from '@/shared/lib/open-vault/encode-snapshot';
import type { GraphSnapshot, RankDocumentsRequest } from '@/shared/lib/open-vault/open-vault-protocol';
import { installInvoke, type TauriApiMock } from '@/tests/helpers/tauri-invoke-calls';

import { answerNameSearch } from '../../scripts/design/look/search-program.mjs';

/** The documents of a palette as the snapshot carries them (`graphSnapshotOf`'s document half). */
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
    documentSummaries: docs.map((doc) => doc.description || doc.definitionPreview || ''),
    documentTags: docs.map((doc) => doc.tags),
    projects: [],
  };
}

/**
 * Answers the documents palette with the app's own Rust code (`site-data serve`): the snapshot of
 * `docs` is held there, and each ranking carries the text of the files it names from `files`, by
 * path, as the app would read them. Resolves with the revision state a palette reads.
 */
export async function documentRowsThroughRust(
  api: TauriApiMock,
  docs: readonly VaultDoc[],
  files: Readonly<Record<string, string>> = {},
): Promise<OpenVaultRevisionState> {
  const bytes = Buffer.from(encodeOpenVaultSnapshot(0, snapshotOf(docs))).toString('base64');
  const held = await answerNameSearch({ command: 'open_vault_snapshot', bytes });
  if ('error' in held) throw new Error(held.error);
  const { snapshot } = held.ok as { snapshot: number };
  installInvoke(api, async ({ command, args }) => {
    const { request } = args as { request: RankDocumentsRequest };
    const carried = Object.fromEntries(
      (request.bodies?.documents ?? []).flatMap((position) => {
        const text = files[docs[position]?.path ?? ''];
        return text === undefined ? [] : [[String(position), text]];
      }),
    );
    const answered = await answerNameSearch({ command, snapshot, request, files: carried });
    if ('error' in answered) throw answered.error;
    return answered.ok;
  });
  return {
    status: 'acknowledged',
    revision: {
      identity: { openId: 1, revision: 1 },
      renew: async () => false,
      nodes: [],
      documents: docs,
      projects: [],
    },
  };
}
