//! The page's copy of the ways to sign in is generated from [`SignInWay`] by `ts-rs` and committed;
//! this test fails while the two differ. Regenerate with
//! `ATLAS_WRITE_GOLDENS=1 cargo test --manifest-path src-tauri/Cargo.toml -p agent-hosting sign_in::bindings`.

use std::path::Path;

use ts_rs::{Config, TS};

use super::SignInWay;

const BINDINGS: &str = "src/shared/lib/agent-chat/sign-in-way.ts";
const WRITE_ENV: &str = "ATLAS_WRITE_GOLDENS";
const COMMAND: &str =
    "cargo test --manifest-path src-tauri/Cargo.toml -p agent-hosting sign_in::bindings";

#[test]
fn the_committed_typescript_matches_the_rust_type() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(BINDINGS);
    let generated = format!(
        "// Generated from `src-tauri/crates/agent-hosting/src/acp/isolation/sign_in.rs` by ts-rs; do not edit. Regenerate with\n// `{WRITE_ENV}=1 {COMMAND}`.\n\n{}export {}\n",
        SignInWay::docs().unwrap_or_default(),
        SignInWay::decl(&Config::new()),
    );
    if std::env::var_os(WRITE_ENV).is_some() {
        std::fs::write(&path, &generated).unwrap();
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{BINDINGS} differs from the Rust type; run `{WRITE_ENV}=1 {COMMAND}`"
    );
}
