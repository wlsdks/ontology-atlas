// Generated from `src-tauri/src/acp/isolation/sign_in.rs` by ts-rs; do not edit. Regenerate with
// `SIGN_IN_WAY_WRITE_BINDINGS=1 cargo test --manifest-path src-tauri/Cargo.toml sign_in::bindings`.

/**
 * Every way `claude auth login --help` offers (2.1.358). The person picks one; none is the default
 * here, since only they know which account pays.
 */
export type SignInWay = "plan" | "console" | "sso";
