// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p atlas-contract --test generated_types`.

/**
 * What the dispatcher answers by itself, whichever operation was asked.
 */
export type DoorCode = 'act-busy' | 'act-cut-off' | 'act-on-record' | 'another-atlas' | 'app-closing' | 'atlas-defect' | 'cannot-lock-record' | 'cannot-record' | 'deadline-passed' | 'invalid-input' | 'offer-expired' | 'target-changed' | 'unknown-operation';

/**
 * Who must act on a failure, and so whether the same call can succeed.
 */
export type FailureClass = "invalid" | "not-allowed" | "changed" | "superseded" | "not-now" | "outside" | "defect";

/**
 * A duration or an age in milliseconds; its field ends in `Ms`.
 */
export type Millis = number;

/**
 * What a caller is told of an operation that did not happen. It quotes nothing of what was sent.
 */
export type OperationFailure = { code: string, class: FailureClass, retry: Retry, };

/**
 * Whether the same call can succeed when it is made again.
 */
export type Retry = { "kind": "never" } | { "kind": "after", afterMs: Millis, } | { "kind": "ask" };
