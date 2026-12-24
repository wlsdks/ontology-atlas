//! `src/shared/contract/the-domain.ts` is written from this domain's operations and committed; this
//! test fails while the two differ.

#![expect(
    clippy::disallowed_methods,
    reason = "this test reads and writes a generated source file, which is no vault"
)]

use std::path::Path;

use atlas_contract::page_types::PageTypes;

use super::*;

const GENERATED: &str = "src/shared/contract/the-domain.ts";
const COMMAND: &str = "ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p the-crate --lib generated_types";

#[test]
fn the_committed_typescript_matches_the_rust_types() {
    let page = PageTypes::new("TheDomainOperations");
    let generated = with_listed(page).text(COMMAND);
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../..")
        .join(GENERATED);
    if std::env::var_os("ATLAS_WRITE_CONTRACT").is_some() {
        std::fs::write(&path, &generated).expect("the TypeScript file is written");
    }
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "[T5] {GENERATED} differs from the Rust types; run `{COMMAND}`"
    );
}
