import type { ConnectorsChangeAsked, ConnectorsFile } from '@/shared/contract/vault';
import { changedOnDiskErrorOf } from '@/shared/lib/vault-folder/native-vault/changed-on-disk';

import { askServeProgram } from '../../scripts/design/look/source-text-program.mjs';

/**
 * The app's own Rust code makes one change of the connectors file `read` holds and hands `write` its text.
 * Rejects as the command does, also when somebody else wrote the file since it was read.
 */
export async function connectorsChangeAnswer(
  asked: ConnectorsChangeAsked,
  read: () => string | null,
  write: (text: string) => Promise<void> | void,
): Promise<ConnectorsFile> {
  const held = read();
  const answered = await askServeProgram({ command: 'vault_connectors_change', content: held ?? undefined, asked });
  if ('error' in answered) throw answered.error;
  const { text, told } = answered.ok as { text: string | null; told: ConnectorsFile };
  if (text !== null) {
    if (read() !== held) {
      throw 'Vault conflict: .ontology-atlas/connectors.json (changed on disk) expectedMtime=null currentMtime=null.';
    }
    await write(text);
  }
  return told;
}

/** The same, its conflict as the page's store is told it. */
export const changeAnswer: typeof connectorsChangeAnswer = async (...asked) => {
  try {
    return await connectorsChangeAnswer(...asked);
  } catch (error) {
    throw changedOnDiskErrorOf(error, '.ontology-atlas/connectors.json') ?? error;
  }
};
