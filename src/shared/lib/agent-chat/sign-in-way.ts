// Generated from `src-tauri/crates/agent-hosting/src/acp/isolation/sign_in.rs` by ts-rs; do not edit. Regenerate with
// `ATLAS_WRITE_GOLDENS=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-hosting sign_in::bindings`.

/**
 * The ways that sign in Atlas's own folder and nothing else. The person picks one; none is the default
 * here, since only they know which account pays. `claude auth login --console` is left out: it signs in
 * the whole computer and can end its subscription sign-in, so people make that one in a terminal.
 */
export type SignInWay = "plan" | "sso";
