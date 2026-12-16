//! The project graph hash cases the app's hash runs in
//! `tests/contract/analysis/project-graph-hash.contract.test.ts`, run here through the documents a
//! vault walk reads. The app compares its hash with receipts this crate wrote and the server the
//! other way, so the cases are one file, `tests/fixtures/project-graph-hash-cases.json`.

#![allow(
    clippy::disallowed_methods,
    reason = "the test reads the shared fixture and writes each case's vault with the standard library"
)]

use std::path::Path;

use confined_files::VaultRoot;
use project_source::project_graph_hash;
use serde::Deserialize;
use vault_document::{DocumentCache, LoadedDocument, LoadedVault};

#[derive(Deserialize)]
struct Case {
    name: String,
    #[serde(rename = "projectSlug")]
    project_slug: String,
    documents: Vec<CaseDocument>,
    hash: String,
}

#[derive(Deserialize)]
struct CaseDocument {
    slug: String,
    text: String,
}

fn cases() -> Vec<Case> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../tests/fixtures/project-graph-hash-cases.json");
    let text = std::fs::read_to_string(&path).expect("the shared fixture is in the repository");
    let cases: Vec<Case> = serde_json::from_str(&text).expect("the fixture is a list of cases");
    assert!(
        cases.len() >= 9,
        "the fixture has its cases: {}",
        cases.len()
    );
    cases
}

/// The hash of the case's documents, each written to the file its slug names and read back by a
/// vault walk, as the server reads them.
fn hash_of(case: &Case) -> String {
    let folder = tempfile::tempdir().expect("folder");
    for document in &case.documents {
        let file = folder.path().join(format!("{}.md", document.slug));
        std::fs::create_dir_all(file.parent().expect("a file has a folder")).expect("folder");
        std::fs::write(&file, &document.text).expect("file");
    }
    let root = VaultRoot::open(folder.path()).expect("vault");
    let vault = LoadedVault::load(&root, &DocumentCache::new()).expect("documents");
    let documents: Vec<&LoadedDocument> = vault.documents().iter().collect();
    assert_eq!(
        documents.len(),
        case.documents.len(),
        "{}: every document was read",
        case.name
    );
    project_graph_hash(&case.project_slug, &documents)
}

#[test]
fn every_shared_case_hashes_as_the_app_hashes_it() {
    let unequal: Vec<String> = cases()
        .iter()
        .filter_map(|case| {
            let hash = hash_of(case);
            (hash != case.hash).then(|| format!("{}: {hash}, the table {}", case.name, case.hash))
        })
        .collect();
    assert!(unequal.is_empty(), "{unequal:#?}");
}
