// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p vault-screens --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** One taught job: the words that stand in its file, and the parts of it that are not read. */
    organization_job: { kind: 'fetch'; input: OrganizationJobInput; output: JobRules; code: 'job-missing' | 'job-unreadable' | 'jobs-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** What an agent program answered to one request so far: results, questions and refused lines. */
    organization_job_answer: { kind: 'query'; input: OrganizationJobAnswerInput; output: JobAnswer; code: 'job-run-not-known' };
    /** The standing rules of a taught job as text to paste, with who decided each. */
    organization_job_copy: { kind: 'fetch'; input: OrganizationJobCopyInput; output: CopiedJob; code: 'job-missing' | 'job-unreadable' | 'jobs-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The file of a taught job as it would read tied to a work of the folder, or to none; it writes nothing. */
    organization_job_linked: { kind: 'fetch'; input: OrganizationJobLinkedInput; output: JobLinked; code: 'job-head-shape' | 'job-missing' | 'job-unreadable' | 'job-work-missing' | 'jobs-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The file of a taught job as it would read under another name; it writes nothing. */
    organization_job_renamed: { kind: 'fetch'; input: OrganizationJobRenamedInput; output: JobRenamed; code: 'job-missing' | 'job-name' | 'job-name-taken' | 'job-title-shape' | 'job-unreadable' | 'jobs-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** What to send to an agent program to try or do a job, with every case masked. */
    organization_job_request: { kind: 'fetch'; input: OrganizationJobRequestInput; output: JobPrompt; code: 'job-missing' | 'job-name' | 'job-sentence' | 'job-unreadable' | 'jobs-unreadable' | 'no-cases' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
    /** The jobs a person taught the AI in one folder, and the files that do not read as one. */
    organization_jobs: { kind: 'fetch'; input: OrganizationJobsInput; output: JobList; code: 'job-missing' | 'job-unreadable' | 'jobs-unreadable' | 'starting' | 'vault-missing' | 'vault-root-not-granted' | 'vault-unreadable' };
  }
}

export type AboutJob = { name: string,
/**
 * Why it is not done at all.
 */
stop: JobStop | null,
/**
 * What it cannot be done without, such as a file.
 */
needs: string | null, };

export type AskedCases = { "kind": "pasted", text: string, } | { "kind": "again", cases: Array<CaseAgain>, };

/**
 * The job that is asked about.
 */
export type AskedJob = { "kind": "kept", jobPath: string, } | { "kind": "new", name: string,
/**
 * The person's own sentence, which becomes its first rule.
 */
sentence: string, };

/**
 * The vault a caller names. It is opened only once it is granted, which is asked when a read runs and
 * never while the input decodes: decoding runs on the main thread, where a folder on a drive that
 * does not answer would freeze the window.
 */
export type AskedVault = string;

/**
 * Who fills a blank.
 */
export type BlankEnd = "decide" | "fill";

/**
 * A blank and the question it has.
 */
export type BlankQuestion = {
/**
 * The blank's name.
 */
about: string, question: string, };

/**
 * A case to do again.
 */
export type CaseAgain = {
/**
 * The number it has on the page, which its result comes back with.
 */
number: number, text: string,
/**
 * What the person asks of the result of this case alone; nothing of it is kept.
 */
note?: string | null,
/**
 * Its result on the page, which the new one starts from.
 */
now?: ResultNow | null, };

/**
 * One case, done.
 */
export type CaseResult = { number: number,
/**
 * The case itself, when it was made up.
 */
madeUp: string | null,
/**
 * The result, each blank in it written `[[name]]`.
 */
text: string, blanks: Array<ResultBlank>,
/**
 * The numbers of the entries it rests on.
 */
used: Array<number>,
/**
 * What the agent thinks may be wrong with following a rule here, or what the case claims that no
 * rule holds.
 */
doubt: string | null, };

export type CopiedJob = { text: string,
/**
 * Parts of the file that could not be read, so the text lacks them.
 */
leftOut: Count, };

/**
 * What each line under a rule is called, in the reader's language.
 */
export type CopyLabels = { question: string, decidedBy: string, day: string, };

/**
 * How many.
 */
export type Count = number;

/**
 * What is known of a run from the lines that came so far.
 */
export type JobAnswer = {
/**
 * What a first request answers about the job; `null` until that line came, and for a request
 * that does cases.
 */
job: AboutJob | null,
/**
 * The cases done, in the order they came.
 */
cases: Array<CaseResult>,
/**
 * Each thing to decide once, in the order they came up.
 */
questions: Array<JobQuestion>,
/**
 * Lines that count for nothing.
 */
refusedLines: Array<RefusedLine>,
/**
 * The rules every result here was made under, by number. Send them back with a result that is
 * done again, so that Rust can tell which rule is new to it.
 */
rules: Array<number>, };

export type JobAsk = { "kind": "first", sentence: string, } | { "kind": "cases", job: AskedJob, cases: AskedCases,
/**
 * Every blank of this job the page has asked about so far, open or answered, so that a
 * case that needs the same is given the same name.
 */
asked?: Array<BlankQuestion> | null, };

/**
 * One case, masked.
 */
export type JobCase = { number: number, text: string,
/**
 * What the person asked of the result of this case alone, in their own words.
 */
note: string | null, };

/**
 * One entry of a job's file.
 */
export type JobEntry = { number: number,
/**
 * What it is about, in a few words: the blank it settles, or the job's name for the sentence
 * the job was named with.
 */
about: string, question: string | null, words: string, decidedBy: string, typedBy: string,
/**
 * `YYYY-MM-DD`.
 */
day: string,
/**
 * The earlier entry this one retires.
 */
replaces: number | null,
/**
 * The sentence the job was named with: the first entry, or a correction of it.
 */
isJobSentence: boolean, };

/**
 * Why a whole file is not read as a job.
 */
export type JobFileProblem = "unreadable" | "not-rules" | "no-title";

/**
 * The page saves `after` over `before`, and to undo that, `before` over `after`.
 */
export type JobLinked = { before: string, after: string, };

/**
 * The jobs of one folder, by file name.
 */
export type JobList = { jobs: Array<ListedJob>, notRead: Array<JobNotRead>, };

/**
 * A file among the jobs that does not read as one.
 */
export type JobNotRead = { jobPath: string, reason: JobFileProblem, };

/**
 * What to send, and what checks the answer.
 */
export type JobPrompt = { prompt: string,
/**
 * Hand it back with the lines of this prompt's answer. The page reads nothing in it.
 */
run: string,
/**
 * The cases as they are sent, masked; none for a first request.
 */
cases: Array<JobCase>,
/**
 * What was put in past the most one request takes, as it was typed and so not masked.
 */
rest: string, };

/**
 * One question about the job.
 */
export type JobQuestion = {
/**
 * The name of the blank it settles.
 */
about: string, question: string,
/**
 * The cases that wait for it.
 */
cases: Array<number>,
/**
 * Entries that say different things about it.
 */
disagree: Array<number>, };

/**
 * The page saves `after` over `before`, and to undo that, `before` over `after`.
 */
export type JobRenamed = {
/**
 * The new name as the file has it: on one line, with identity numbers masked.
 */
name: string, before: string, after: string, };

export type JobRules = { jobPath: string, name: string,
/**
 * The entries that stand, in the order they were kept. The first of a job Atlas made is the
 * sentence the person said it in.
 */
rules: Array<JobEntry>, notRead: Array<NotRead>, };

export type JobStop = { why: string,
/**
 * What can be done in its place, when the agent said.
 */
instead: string | null, };

/**
 * Why a line was refused.
 */
export type LineRefusal = "shape" | "not-asked" | "already-answered" | "out-of-place" | "rule-not-given" | "blank";

/**
 * The work of the folder a job was taught for.
 */
export type LinkedWork = {
/**
 * Its document's path, without `.md`.
 */
path: string, title: string, };

export type ListedJob = { jobPath: string, name: string,
/**
 * The day of its last answer, `YYYY-MM-DD`; `null` with no entry.
 */
lastDay: string | null,
/**
 * The work of the folder its file says it is; `null` too when that document is gone.
 */
work: LinkedWork | null, };

/**
 * A part of a job's file that is kept in it and counts as no rule.
 */
export type NotRead = {
/**
 * The line of the file it starts on, from 1.
 */
line: Count,
/**
 * Its lines as they are.
 */
text: string, reason: NotReadReason, };

/**
 * Why a section is not read.
 */
export type NotReadReason = "outside-section" | "no-number" | "number-used-twice" | "unknown-line" | "field-twice" | "field-missing" | "no-words" | "day" | "replaces";

export type OrganizationJobAnswerInput = {
/**
 * The `run` its request came with.
 */
run: string,
/**
 * Every line of the answer so far, in the order they came.
 */
lines: Array<string>, };

export type OrganizationJobCopyInput = { vaultPath: AskedVault, jobPath: string, labels: CopyLabels, };

export type OrganizationJobInput = { vaultPath: AskedVault, jobPath: string, };

export type OrganizationJobLinkedInput = { vaultPath: AskedVault, jobPath: string,
/**
 * The work of the folder the job is; `null` for none.
 */
work?: string | null, };

export type OrganizationJobRenamedInput = { vaultPath: AskedVault, jobPath: string,
/**
 * As the person typed it.
 */
name: string, };

export type OrganizationJobRequestInput = { vaultPath: AskedVault, ask: JobAsk, };

export type OrganizationJobsInput = { vaultPath: AskedVault, };

/**
 * A line that was not kept.
 */
export type RefusedLine = {
/**
 * The case it names, when that is one asked for.
 */
case: number | null, reason: LineRefusal, };

export type ResultBlank = { name: string, end: BlankEnd, };

/**
 * A result as the page holds it, its blanks as the answer wrote them.
 */
export type ResultNow = { text: string, questions: Array<BlankQuestion>,
/**
 * The `rules` of the answer it came with.
 */
rules: Array<number>, };
