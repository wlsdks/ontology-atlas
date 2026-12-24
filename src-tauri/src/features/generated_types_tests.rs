//! `src/features/<folder>/contract.ts` is written from each feature's operations and committed; this
//! test fails while the two differ.

use std::path::Path;

use atlas_contract::Reading;
use atlas_contract::page_types::PageTypes;

use super::page_types;

const COMMAND: &str = "ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types";

/// The file joins the page's one map of operations by itself, so no shared file names a feature.
fn of_a_feature() -> PageTypes {
    PageTypes::joining("@/shared/lib/atlas-client/call", "Operations")
        .import::<Reading>("@/shared/contract/reading")
}

#[test]
fn the_committed_typescript_matches_the_rust_types() {
    let mut differing = Vec::new();
    for (feature, page) in page_types(of_a_feature) {
        let folder = feature.replace('_', "-");
        let file = format!("src/features/{folder}/contract.ts");
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../src/features")
            .join(&folder)
            .join("contract.ts");
        let generated = page.text(COMMAND);
        if std::env::var_os("ATLAS_WRITE_CONTRACT").is_some() {
            std::fs::write(&path, &generated).expect("the feature has its folder in the page");
        }
        let committed = std::fs::read_to_string(&path)
            .unwrap_or_default()
            .replace("\r\n", "\n");
        if committed != generated {
            differing.push(file);
        }
    }
    assert!(
        differing.is_empty(),
        "[T5] {} differs from the Rust types; run `{COMMAND}`",
        differing.join(", ")
    );
}
