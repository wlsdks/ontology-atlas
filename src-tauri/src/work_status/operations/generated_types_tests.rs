//! `src/shared/contract/work-status.ts` is written from Running's operations and committed; this
//! test fails while the two differ, or while an operation is missing from one of the two lists.

use std::path::Path;

use act_door::CatalogueBuilder;
use atlas_contract::Reading;
use atlas_contract::page_types::PageTypes;

use super::*;

const GENERATED: &str = "src/shared/contract/work-status.ts";
const COMMAND: &str = "ATLAS_WRITE_CONTRACT=1 cargo test --manifest-path src-tauri/Cargo.toml -p ontology-atlas --lib generated_types";

fn page_types() -> PageTypes {
    PageTypes::new("WorkStatusOperations")
        .import::<Reading>("./reading")
        .fetch::<WorkStatusActivity>()
        .fetch::<WorkStatusActivityStamps>()
        .fetch::<WorkStatusAgentSessions>()
        .fetch::<WorkStatusCommandLine>()
        .fetch::<WorkStatusField>()
        .fetch::<WorkStatusFieldLights>()
        .fetch::<WorkStatusFieldNames>()
        .fetch::<WorkStatusFilePulse>()
        .fetch::<WorkStatusFingerprint>()
        .fetch::<WorkStatusLoad>()
        .fetch::<WorkStatusRead>()
        .fetch::<WorkStatusStepTrail>()
}

#[test]
fn the_committed_typescript_matches_the_rust_types() {
    let generated = page_types().text(COMMAND);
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

#[test]
fn the_page_can_ask_every_operation_and_only_those_the_catalogue_answers() {
    let app = tauri::test::mock_app();
    let mut catalogue = CatalogueBuilder::default();
    register(&mut catalogue, &Running::of(app.handle()));
    let catalogue = catalogue.build().expect("no name twice");
    let mut answered: Vec<_> = catalogue.names().collect();
    answered.sort_unstable();
    assert_eq!(page_types().names(), answered);
}
