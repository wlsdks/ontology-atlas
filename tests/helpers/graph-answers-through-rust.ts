import type {
  ChangesAnswer,
  ChangesQuestion,
  FolderHealthAnswer,
  ReachAnswer,
  ReachQuestion,
} from '@/shared/lib/open-vault/graph-protocol';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';

import { askServeProgram } from '../../scripts/design/look/source-text-program.mjs';

/** The graph questions of a folder `heldFolderThroughRust` opened, answered by the app's own Rust code. */
async function ask<Answer>(command: string, at: OpenVaultIdentity, question?: object): Promise<Answer> {
  const answered = await askServeProgram({ command, at, question });
  if ('error' in answered) throw new Error(answered.error);
  return answered.ok as Answer;
}

export const reachThroughRust = <Ask extends ReachQuestion['ask']>(at: OpenVaultIdentity, question: Extract<ReachQuestion, { ask: Ask }>) =>
  ask<Extract<ReachAnswer, { ask: Ask }>>('open_vault_reach', at, question);

export const healthThroughRust = (at: OpenVaultIdentity) => ask<FolderHealthAnswer>('open_vault_health', at);

export const changesThroughRust = <Ask extends ChangesQuestion['ask']>(at: OpenVaultIdentity, question: Extract<ChangesQuestion, { ask: Ask }>) =>
  ask<Extract<ChangesAnswer, { ask: Ask }>>('open_vault_changes', at, question);
