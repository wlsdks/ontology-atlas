import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import { FILES_PER_QUESTION_MAX, type ConceptCodeFolder, type DocDatesQuestion, type DocDatesReply, type EvidenceQuestion, type EvidenceReply, type FileAnswer } from './evidence-protocol';
import type { OpenVaultIdentity } from './open-vault-protocol';

/** An answer, or why Git gave none: `history-moving` as in a rebase, `unreadable` outside a repository. */
type EvidenceAnswer<Answer extends EvidenceReply['answer']> = Extract<EvidenceReply, { answer: Answer | 'unreadable' | 'history-moving' }>;

/**
 * The only callers of `open_vault_evidence_states` and `open_vault_doc_dates`
 * (`src-tauri/src/open_vault/evidence.rs`). Each rejects with an `OpenVaultError` code, or
 * `no-runtime` outside the app. `look` is `git-look.ts`'s number.
 */
function askEvidence<Reply extends EvidenceReply>(at: OpenVaultIdentity, look: number, question: EvidenceQuestion): Promise<Reply> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke('open_vault_evidence_states', { at, look, question });
}

function askDocDates<Reply extends DocDatesReply>(at: OpenVaultIdentity, look: number, question: DocDatesQuestion): Promise<Reply> {
  if (!isTauri()) return Promise.reject(codedFailure('no-runtime'));
  return invoke('open_vault_doc_dates', { at, look, question });
}

/** How each concept of the folder held at `at` stands on the code it cites. */
export function evidenceStatesOfOpenVault(at: OpenVaultIdentity, look: number): Promise<EvidenceAnswer<'measured' | 'no-paths'>> {
  return askEvidence(at, look, { ask: 'states' });
}

/** The notes a recheck may take: their cited code moved after them. */
export function staleNotesOfOpenVault(at: OpenVaultIdentity, look: number): Promise<EvidenceAnswer<'stale-notes'>> {
  return askEvidence(at, look, { ask: 'stale-notes' });
}

/** Every concept of the page whose cited code moved after its note, a project too, with each file that did. */
export function movedCodeOfOpenVault(at: OpenVaultIdentity, look: number): Promise<EvidenceAnswer<'stale-notes'>> {
  return askEvidence(at, look, { ask: 'moved-code' });
}

/**
 * What the map says of each file: the concepts it touches, each with its reason, that none does, or
 * why it was not looked at. Names decide; no file is opened. `paths` are as an agent or Git wrote
 * them; relative ones are read from `workingFolder`, and for `null` from the code folder. `project`
 * leaves out the concepts only other projects contain.
 */
export async function conceptsOfFilesInOpenVault(
  at: OpenVaultIdentity,
  look: number,
  paths: readonly string[],
  workingFolder: string | null,
  project: string | null = null,
): Promise<readonly FileAnswer[]> {
  const questions: Promise<Extract<EvidenceReply, { answer: 'concepts-of' }>>[] = [];
  for (let from = 0; from < paths.length; from += FILES_PER_QUESTION_MAX) {
    questions.push(askEvidence(at, look, { ask: 'concepts-of', paths: paths.slice(from, from + FILES_PER_QUESTION_MAX), from: workingFolder, project }));
  }
  return (await Promise.all(questions)).flatMap((reply) => reply.files);
}

/** The folder the code of the concept at `slug` is looked for in, whether or not it cites any. */
export async function codeFolderOfConceptInOpenVault(at: OpenVaultIdentity, look: number, slug: string): Promise<ConceptCodeFolder> {
  return (await askEvidence<Extract<EvidenceReply, { answer: 'code-folder-of' }>>(at, look, { ask: 'code-folder-of', slug })).folder;
}

/** The notes each commit changed last; a note in no list is dated by its file. */
export function docDatesOfOpenVault(at: OpenVaultIdentity, look: number): Promise<Extract<DocDatesReply, { answer: 'dates' | 'history-moving' }>> {
  return askDocDates(at, look, { ask: 'dates' });
}

/** The concepts changed in the last `days`, or in the window Rust picks for `null`, the newest first. */
export function recentConceptsOfOpenVault(
  at: OpenVaultIdentity,
  look: number,
  nowMs: number,
  days: number | null,
): Promise<Extract<DocDatesReply, { answer: 'recent' | 'history-moving' }>> {
  return askDocDates(at, look, { ask: 'recent', nowMs, days });
}

/** The notes changed within the last week, the newest first. */
export function recentNotesOfOpenVault(
  at: OpenVaultIdentity,
  look: number,
  nowMs: number,
): Promise<Extract<DocDatesReply, { answer: 'recent-notes' | 'history-moving' }>> {
  return askDocDates(at, look, { ask: 'recent-notes', nowMs });
}
