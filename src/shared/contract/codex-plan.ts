// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** How much of its plan Codex has used, or nothing where it told nothing or is switched off. */
    codex_plan_use: { kind: 'fetch'; input: CodexPlanUseInput; output: CodexUse | null; code: never };
  }
}

/**
 * One limit of Codex's plan.
 */
export type CodexLimit = { percent: number, lasts: LimitLasts, resetsAt: Moment | null, };

export type CodexPlanUseInput = {
/**
 * Codex is asked, and asks OpenAI, unless it did within the minute. Else only what it said last is given.
 */
asks: boolean, };

export type CodexUse = { limits: Array<CodexLimit>, readAt: Moment, };

/**
 * By this a person tells the limits apart.
 */
export type LimitLasts = { "kind": "hours", count: number, } | { "kind": "week" } | { "kind": "days", count: number, } | { "kind": "untold" };

/**
 * A moment, told as RFC 3339 in UTC to the millisecond, `2026-12-24T07:13:54.567Z`; its field ends
 * in `At`.
 */
export type Moment = string;
