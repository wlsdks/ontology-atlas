//! `src/shared/contract/reading.ts` is written from this crate's types by `ts-rs` and committed;
//! this test fails while the two differ.

#![expect(
    clippy::disallowed_methods,
    reason = "this test reads and writes a generated source file, which is no vault"
)]

use std::path::Path;

use atlas_contract::{Reading, Why};
use ts_rs::{Config, TS};

const GENERATED: &str = "src/shared/contract/reading.ts";
const COMMAND: &str = "ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p atlas-contract --test generated_types";

fn declaration<T: TS>(config: &Config) -> String {
    let docs = T::docs().unwrap_or_default();
    format!("{docs}export {}\n", T::decl(config))
}

fn generated() -> String {
    let config = Config::new();
    [
        format!("// Generated from `src-tauri/crates/atlas-contract/src/reading.rs`; do not edit. Regenerate with\n// `{COMMAND}`.\n"),
        declaration::<Reading>(&config),
        declaration::<Why>(&config),
    ]
    .join("\n")
}

#[test]
fn the_committed_typescript_matches_the_rust_types() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(GENERATED);
    let generated = generated();
    if std::env::var_os("ATLAS_WRITE_CONTRACT").is_some() {
        std::fs::write(&path, &generated).expect("the TypeScript file is written");
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "{GENERATED} differs from the Rust types; run `{COMMAND}`"
    );
}
