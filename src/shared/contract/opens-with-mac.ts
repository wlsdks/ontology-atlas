// Generated from the Rust types; do not edit. Regenerate with
// `ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types`.

declare module '@/shared/lib/atlas-client/call' {
  interface Operations {
    /** Whether macOS opens Atlas as the person logs in. */
    opens_with_mac: { kind: 'fetch'; input: OpensWithMacInput; output: LoginOpening; code: never };
  }
}

export type LoginOpening = "on" | "off" | "turned-off-in-settings" | "not-here";

export type OpensWithMacInput = Record<symbol, never>;
