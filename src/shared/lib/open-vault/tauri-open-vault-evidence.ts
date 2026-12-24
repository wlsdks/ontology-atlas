import { invoke, isTauri } from '@tauri-apps/api/core';

import { codedFailure } from '@/shared/lib/failures/failure-code';

import { FILES_PER_QUESTION_MAX, type DocDatesQuestion, type DocDatesReply, type EvidenceQuestion, type EvidenceReply, type FileConcept } from './evidence-protocol';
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

/** For each path, the positions of the capability notes that cite it, by any name commits gave it, or a folder it lies in. */
export async function capabilitiesCitingInOpenVault(
  at: OpenVaultIdentity,
  look: number,
  paths: readonly string[],
  project: string | null,
): Promise<readonly (readonly number[])[]> {
  const reply = await askEvidence<Extract<EvidenceReply, { answer: 'cited-by' }>>(at, look, { ask: 'cited-by', paths: [...paths], project });
  return reply.capabilities;
}

/**
 * For each file a tool call named, the concept that holds it: `exact` is a fact (its own note, or its
 * `path:`), `near` a likeness, which may be a domain, and `null` says none does or several do equally.
 * Names decide; no file is opened. `paths` are as
 * the agent wrote them, at most `FILES_PER_QUESTION_MAX`; relative ones are read from
 * `workingFolder`, the folder the agent runs in, and for `null` from the code folder.
 */
export async function conceptsOfFilesInOpenVault(
  at: OpenVaultIdentity,
  look: number,
  paths: readonly string[],
  workingFolder: string | null,
): Promise<readonly (FileConcept | null)[]> {
  const reply = await askEvidence<Extract<EvidenceReply, { answer: 'concepts-of' }>>(at, look, { ask: 'concepts-of', paths: [...paths], from: workingFolder });
  return reply.concepts;
}

/** For each absolute path, the ids of every concept that cites it, or the nearest folder over it. Asks no Git. */
export async function conceptsCitingInOpenVault(at: OpenVaultIdentity, look: number, paths: readonly string[]): Promise<readonly (readonly string[])[]> {
  const questions: Promise<Extract<EvidenceReply, { answer: 'concepts-citing' }>>[] = [];
  for (let from = 0; from < paths.length; from += FILES_PER_QUESTION_MAX) {
    questions.push(askEvidence(at, look, { ask: 'concepts-citing', paths: paths.slice(from, from + FILES_PER_QUESTION_MAX) }));
  }
  return (await Promise.all(questions)).flatMap((reply) => reply.concepts);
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
