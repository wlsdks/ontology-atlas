/**
 * The jobs a person taught the AI (`docs/specs/2026-12-24-teach-the-ai-a-job.md`), as the page asks
 * for them. Every rule is Rust's (`src-tauri/crates/organization-documents`): the page sends what was
 * typed, hands a prompt to the agent program, and shows what the answer's lines are read as.
 */
import type { AskedCases, AskedJob, BlankQuestion, CopyLabels, JobAsk } from '@/shared/contract/organization';
import { call } from '@/shared/lib/atlas-client/call';
import type { HandReceipt } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriInvoke } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { withOneRetry } from './hand-write-failure';

/** The jobs of the folder, by file name. Which one was used last is the page's to remember. */
export const taughtJobs = (vaultPath: string) => call('organization_jobs', { vaultPath });

/** One job, with the rules that stand. */
export const taughtJob = (vaultPath: string, jobPath: string) => call('organization_job', { vaultPath, jobPath });

/** The job's file as it would read under the name `name`. Nothing is written: the page saves it. */
export const jobRenamed = (vaultPath: string, jobPath: string, name: string) => call('organization_job_renamed', { vaultPath, jobPath, name });

/** The job's file as it would read tied to the work document at `work`, or to none. Nothing is written. */
export const jobLinked = (vaultPath: string, jobPath: string, work: string | null) => call('organization_job_linked', { vaultPath, jobPath, work });

/** The rules that stand as text to paste, with what each line under a rule is called in `labels`. */
export const jobCopy = (vaultPath: string, jobPath: string, labels: CopyLabels) => call('organization_job_copy', { vaultPath, jobPath, labels });

const requestOf = (vaultPath: string, ask: JobAsk) => call('organization_job_request', { vaultPath, ask });

/** Asks what the job of `sentence` is, and for four made-up cases of it done. */
export const firstJobRequest = (vaultPath: string, sentence: string) => requestOf(vaultPath, { kind: 'first', sentence });

/**
 * Asks for cases done: what a person pasted, or cases of the page again under their numbers. `asked` is
 * every blank of the job asked about so far, so that one thing keeps one name.
 */
export const jobCasesRequest = (vaultPath: string, job: AskedJob, cases: AskedCases, asked: BlankQuestion[]) =>
  requestOf(vaultPath, { kind: 'cases', job, cases, asked });

/**
 * What every line of one answer so far is read as. `run` is the one its own prompt came with, so a
 * line of another request counts for nothing. Ask again with all the lines each time one more comes.
 */
export const readJobAnswer = (run: string, lines: readonly string[]) => call('organization_job_answer', { run, lines });

/** What a person said: an answer to a question, or how a result should differ. */
export interface SaidWords {
  /** The question's `about`, or else what the words are about. */
  about: string;
  question: string | null;
  words: string;
}

export interface JobAnswerToKeep {
  job:
    | {
        /** Nothing is kept of the job yet, so its sentence is kept too, as rule 1. */
        kind: 'new';
        name: string;
        sentence: string;
        /** `null` keeps the sentence alone: a job with nothing to ask. */
        answer: SaidWords | null;
        /** The path of the work document it was started from. */
        work: string | null;
      }
    | {
        kind: 'kept';
        jobPath: string;
        answer: SaidWords;
      }
    | {
        /** New words for the standing rule `replaces`, about the same thing; the old ones then count no more. */
        kind: 'correction';
        jobPath: string;
        replaces: number;
        /** The words of that rule as they were read: another writer may have used its number since. */
        replacedWords: string;
        words: string;
      };
  decidedBy: string;
  typedBy: string;
}

export interface KeptJobAnswer {
  jobPath: string;
  /** Numbered when another job already had the name. */
  name: string;
  /** The number of the answer, or 1 when only the sentence was kept. */
  number: number;
  /** For `nativeOrganizationUndoHandWrite`. */
  receipt: HandReceipt;
}

/**
 * Keeps what a person said in the job's file on the day `today`, and makes the file of a new job. `null` outside the app.
 * Rejects with a code; `useKnownFailure` reads its sentence from the `failures` messages.
 */
export async function keepJobAnswer(rootPath: string, keep: JobAnswerToKeep, today: string): Promise<KeptJobAnswer | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return withOneRetry(() => invoke<KeptJobAnswer>('organization_keep_job_answer', { rootPath, keep, today }));
}
