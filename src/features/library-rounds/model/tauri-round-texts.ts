import { getTauriInvoke } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import type { RoundText } from './round-texts-protocol';

/** A page's text, and the text the pass found there; `null` for a new page. */
export interface RoundPageText {
  text: string;
  before: string | null;
}

/**
 * What Rust makes of the page texts a pass holds (`wiki_pages::round_text`), one answer per page,
 * in order. Rejects outside the app, where no pass runs.
 */
export async function readRoundTexts(pages: readonly RoundPageText[]): Promise<RoundText[]> {
  if (pages.length === 0) return [];
  const invoke = getTauriInvoke();
  if (!invoke) throw new Error('no-runtime: a pass runs only in the installed app');
  return invoke<RoundText[]>('read_round_texts', { pages: pages.map(({ text, before }) => [text, before]) });
}

/** Why `text` is no draft a pass may leave over `before`; `null` for one it may. */
export async function roundDraftProblem(text: string, before: string | null): Promise<RoundText['problem']> {
  return (await readRoundTexts([{ text, before }]))[0]!.problem;
}
