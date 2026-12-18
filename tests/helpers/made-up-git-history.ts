import type { heldFolderOf } from '@/entities/vault-session';
import type { EvidenceQuestion, EvidenceReply } from '@/shared/lib/open-vault/evidence-protocol';

import type { HeldVaultThroughRust } from './held-vault-through-rust';

export interface MadeUpChange {
  exists?: boolean;
  isDir?: boolean;
  lastChangedAt?: string | null;
  lastCommit?: string | null;
}

/**
 * What Git would say of a folder, for `site-data serve` to answer evidence from
 * (`src-tauri/crates/site-data/src/serve/evidence.rs`). A path in neither list is as `others` says,
 * and without one was never committed and is not on the disk.
 */
export interface MadeUpHistory {
  /** By path under the folder. */
  documents?: Record<string, MadeUpChange>;
  /** By path under the repository. */
  cited?: Record<string, MadeUpChange>;
  uncommitted?: string[];
  others?: MadeUpChange;
  /** A file then and now, which tells whether more than comments changed. */
  texts?: { path: string; commit: string; before: string | null; after: string | null }[];
}

const EVIDENCE_COMMANDS = new Set(['open_vault_evidence_states', 'open_vault_doc_dates']);

/** The mocked bridge of a folder whose history is whatever `historyNow` says when Rust is asked. */
export function bridgeWithHistory(folder: HeldVaultThroughRust, historyNow: () => MadeUpHistory | null) {
  return (command: string, args: unknown): Promise<unknown> => {
    const history = EVIDENCE_COMMANDS.has(command) ? historyNow() : null;
    return folder.invoke(command, history ? { ...(args as object), history } : args);
  };
}

type HeldFolder = NonNullable<ReturnType<typeof heldFolderOf>>;

/** How each concept of `held` stands by id: `current`, `stale`, `gone`, or absent when unknown. */
export async function verdictsOf(folder: HeldVaultThroughRust, held: HeldFolder, history: MadeUpHistory): Promise<Map<string, string>> {
  const question: EvidenceQuestion = { ask: 'states' };
  const reply = (await folder.invoke('open_vault_evidence_states', { at: held.identity, look: 0, question, history })) as EvidenceReply;
  if (reply.answer !== 'measured') throw new Error(`the folder answered ${reply.answer}`);
  const idAt = (at: number) => held.ontology.nodes[at]!.id;
  return new Map([
    ...reply.current.map((at) => [idAt(at), 'current'] as const),
    ...reply.changed.map(({ concept, gone }) => [idAt(concept), gone ? 'gone' : 'stale'] as const),
  ]);
}
