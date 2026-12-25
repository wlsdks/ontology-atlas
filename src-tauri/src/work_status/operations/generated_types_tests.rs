//! `src/shared/contract/work-status.ts` is written from Running's operations and committed; this
//! test fails while the two differ.

use std::path::Path;

use atlas_contract::Reading;
use atlas_contract::page_types::PageTypes;

use super::*;

const GENERATED: &str = "src/shared/contract/work-status.ts";
const COMMAND: &str = "ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types";

#[test]
fn the_committed_typescript_matches_the_rust_types() {
    let page = PageTypes::new("WorkStatusOperations")
        .import::<Reading>("./reading")
        // A plain command answers it, as its bytes go through a channel.
        .shared::<crate::app_shell::terminal::Attached>();
    let generated = with_listed(page).text(COMMAND);
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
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
