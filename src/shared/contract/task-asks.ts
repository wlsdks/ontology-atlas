// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Acts {
    /** Answers what the agent of a started task asks, once. */
    task_ask_answer: { kind: 'act'; input: TaskAskAnswerInput; shown: null; did: null; code: 'task-ask-answer-does-not-fit' | 'task-ask-not-waiting' };
  }
  interface Streams {
    /** What the agent of each started task asks the person now. */
    task_asks: { kind: 'stream'; input: TaskAsksInput; snapshot: TaskAsksSnapshot; item: TaskAsksItem; code: never };
  }
}

export type AskId = string;

export type AskedOption = { label: string, description: string, };

export type AskedQuestion = { text: string, takesSeveral: boolean, options: Array<AskedOption>, };

/**
 * The id the task has in the list of started work.
 */
export type AskingTask = string;

export type AskingTerminal = string;

/**
 * What a tool was given under one name.
 */
export type Field = { name: string,
/**
 * A text as it is, all else as JSON.
 */
value: string, };

export type GivenAnswer = { "kind": "allow-once", } | { "kind": "refuse", reason: string, } | { "kind": "choose", picked: Array<Array<string>>, };

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;

/**
 * One request of a task's agent that waits for the person.
 */
export type TaskAsk = { id: AskId, task: AskingTask,
/**
 * The terminal the same question stands on.
 */
terminal: AskingTerminal, askedAt: Moment | null,
/**
 * The whole path of the folder the agent works in, where that is not in the task's folder.
 */
elsewhere: string | null, what: Wanted, };

export type TaskAskAnswerInput = {
/**
 * As the list of requests has it.
 */
ask: string, answer: GivenAnswer, };

export type TaskAsksInput = Record<symbol, never>;

export type TaskAsksItem = { "kind": "came", ask: TaskAsk, } | { "kind": "went", id: AskId, };

export type TaskAsksSnapshot = {
/**
 * The one that came first, first.
 */
asks: Array<TaskAsk>, };

export type Wanted = { "kind": "command", command: string,
/**
 * The agent's own words for it.
 */
description: string | null, inBackground: boolean, limitMs: Millis | null, others: Array<Field>, } | { "kind": "edit",
/**
 * From the task's folder where it is in there, else the whole path.
 */
file: string, before: string, after: string, everywhere: boolean, others: Array<Field>, } | { "kind": "write",
/**
 * As that of an edit.
 */
file: string, text: string, others: Array<Field>, } | { "kind": "tool", name: string, fields: Array<Field>, } | { "kind": "plan", plan: string, } | { "kind": "choice", questions: Array<AskedQuestion>, };
