import { useMemo } from 'react';

import { useGitAnswer, useOpenFolderRoot, type GitQuestion } from '@/features/vault-ontology';
import { call } from '@/shared/lib/atlas-client/call';
import { conceptsCitingInOpenVault } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { filesByCitation, type LastWork } from './last-work';

const lastWorkOf = (vaultPath: string): GitQuestion<LastWork> => ({
  key: 'last-work',
  async ask(at, look) {
    const reply = await call('last_work', { vaultPath });
    if (reply.kind === 'failed') throw new Error(reply.failure.code);
    const read = reply.value;
    if (read.kind !== 'found') return { value: read };
    const { work } = read;
    const citing = await conceptsCitingInOpenVault(at, look, work.files.map((file) => `${work.sourceRoot}/${file.path}`));
    return { value: { kind: 'found', work, files: filesByCitation(work.files, citing) } };
  },
  isSame: (shown, next) => JSON.stringify(shown) === JSON.stringify(next),
});

export type LastWorkState = { kind: 'no-folder' } | { kind: 'reading' } | { kind: 'failed' } | LastWork;

/** The last work that changed code in the repository the open folder maps. */
export function useLastWork(): LastWorkState {
  const root = useOpenFolderRoot();
  const question = useMemo(() => (root === null ? null : lastWorkOf(root)), [root]);
  const { value, status } = useGitAnswer(question);
  if (root === null) return { kind: 'no-folder' };
  if (value) return value;
  return { kind: status === 'unreadable' ? 'failed' : 'reading' };
}
