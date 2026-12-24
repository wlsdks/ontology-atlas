/**
 * The jobs a person taught the AI (`docs/specs/2026-12-24-teach-the-ai-a-job.md`), as the page asks
 * for them. Every rule is Rust's (`src-tauri/crates/organization-documents`): the page sends what was
 * typed, hands a prompt to the agent program, and shows what the answer's lines are read as.
 */
import type { AskedCases, AskedJob, JobAsk } from '@/shared/contract/organization';
import { call, type Operations, type Reply, type SharedCode } from '@/shared/lib/atlas-client/call';
import type { HandReceipt } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { getTauriInvoke } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { rawFailure, withOneRetry } from './hand-write-failure';

export type {
  AboutJob,
  AskedCases,
  AskedJob,
  CaseResult,
  JobAnswer,
  JobCase,
  JobEntry,
  JobList,
  JobPrompt,
  JobQuestion,
  JobRules,
  JobStop,
  ListedJob,
  RefusedLine,
  ResultBlank,
} from '@/shared/contract/organization';

type Told<Name extends keyof Operations> = Promise<Reply<Operations[Name]['output'], Operations[Name]['code'] | SharedCode>>;

/** The jobs of the folder, by file name. Which one was used last is the page's to remember. */
export const taughtJobs = (vaultPath: string): Told<'organization_jobs'> => call('organization_jobs', { vaultPath });

/** One job, with the rules that stand. */
export const taughtJob = (vaultPath: string, jobPath: string): Told<'organization_job'> => call('organization_job', { vaultPath, jobPath });

/** One job as text to paste. Its fields are called what `labels` says, in the reader's language. */
export const taughtJobCopy = (
  vaultPath: string,
  jobPath: string,
  labels: Operations['organization_job_copy']['input']['labels'],
): Told<'organization_job_copy'> => call('organization_job_copy', { vaultPath, jobPath, labels });

const requestOf = (vaultPath: string, ask: JobAsk): Told<'organization_job_request'> => call('organization_job_request', { vaultPath, ask });

/** Asks what the job of `sentence` is, and for four made-up cases of it done. */
export const firstJobRequest = (vaultPath: string, sentence: string) => requestOf(vaultPath, { kind: 'first', sentence });

/** Asks for cases done: what a person pasted, or cases of the page again under their numbers. */
export const jobCasesRequest = (vaultPath: string, job: AskedJob, cases: AskedCases) => requestOf(vaultPath, { kind: 'cases', job, cases });

/**
 * What every line of one answer so far is read as. `run` is the one its own prompt came with, so a
 * line of another request counts for nothing. Ask again with all the lines each time one more comes.
 */
export const readJobAnswer = (run: string, lines: readonly string[]): Told<'organization_job_answer'> => call('organization_job_answer', { run, lines });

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
 * Keeps what a person said in the job's file on the day `today`, and makes the file of a new job. `null` outside the app. Rejects with a code `jobKeepFailureOf` reads.
 */
export async function keepJobAnswer(rootPath: string, keep: JobAnswerToKeep, today: string): Promise<KeptJobAnswer | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return withOneRetry(() => invoke<KeptJobAnswer>('organization_keep_job_answer', { rootPath, keep, today }));
}

const KEEP_FAILURES = [
  'organization-job-name',
  'organization-job-sentence',
  'organization-job-about',
  'organization-job-words',
  'organization-job-decided-by',
  'organization-job-typed-by',
  'organization-job-replaces',
  'organization-job-no-job',
  'organization-job-not-readable',
  'organization-job-no-free-name',
  'organization-job-read-back',
  'organization-file-changed',
] as const;

export type JobKeepFailure = (typeof KEEP_FAILURES)[number];

/** The code an answer was not kept with; `null` for any other failure, such as a full disk. */
export function jobKeepFailureOf(error: unknown): JobKeepFailure | null {
  const raw = rawFailure(error);
  return KEEP_FAILURES.find((code) => raw === code || raw.startsWith(`${code}:`)) ?? null;
}
