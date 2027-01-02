// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Hands the system one notification, which it may still not show. */
    attention_notify: { kind: 'cue'; input: AttentionNotifyInput; output: null; code: 'attention-refused' };
    /** The system, and whether it can be handed a notification. */
    attention_readiness: { kind: 'query'; input: AttentionReadinessInput; output: Readiness; code: never };
    /** Asks for the person by the app's icon in the Dock or the taskbar. */
    attention_request: { kind: 'cue'; input: AttentionRequestInput; output: null; code: 'attention-refused' };
    /** Whether the person is looking at the window. */
    attention_window_focused: { kind: 'query'; input: AttentionWindowFocusedInput; output: boolean; code: never };
  }
}

export type AttentionNotifyInput = { title: string, body: string, sounds: boolean, };

export type AttentionReadinessInput = Record<symbol, never>;

export type AttentionRequestInput = {
/**
 * A waiting agent keeps asking until the person returns; a finished or failed task asks once.
 */
isWaiting: boolean, };

export type AttentionWindowFocusedInput = Record<symbol, never>;

/**
 * Not a permission: whether the system shows the banner is the person's system setting, which no
 * call reads.
 */
export type NotificationSupport = "available" | "unavailable";

export type Platform = "macos" | "windows" | "linux";

export type Readiness = { platform: Platform, notifications: NotificationSupport, };
