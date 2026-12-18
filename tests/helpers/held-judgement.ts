import { heldFolderOf } from '@/entities/vault-session/model/held-folder/held-open';
import type { VaultDoc } from '@/entities/docs-vault';
import type { ValidationAnswer, ValidationQuestion } from '@/shared/lib/open-vault/validation-protocol';

import { heldVaultThroughRust } from './held-vault-through-rust';

/** A folder of notes as the app's Rust holds it, for a contract that states what Rust must say of them. */
export interface HeldJudgement {
  /** The row the folder holds of the note at `slug`. */
  row(slug: string): VaultDoc;
  ask<Question extends ValidationQuestion>(question: Question): Promise<Extract<ValidationAnswer, { type: Question['type'] }>>;
}

/** Opens `notes`, each by its slug. */
export async function heldJudgement(notes: Readonly<Record<string, string>>): Promise<HeldJudgement> {
  const folder = await heldVaultThroughRust(Object.fromEntries(Object.entries(notes).map(([slug, text]) => [`${slug}.md`, text])));
  const manifest = folder.vault().manifest!;
  const at = heldFolderOf(manifest)!.identity;
  return {
    row(slug) {
      const row = manifest.docs.find((doc) => doc.slug === slug);
      if (!row) throw new Error(`the folder holds no note at ${slug}`);
      return row;
    },
    ask: <Question extends ValidationQuestion>(question: Question) =>
      folder.invoke('open_vault_validation', { at, ask: question }) as Promise<Extract<ValidationAnswer, { type: Question['type'] }>>,
  };
}
