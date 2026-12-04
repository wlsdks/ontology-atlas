//! The report of the committed fixture folder, today 2026-11-25, held to
//! `fixtures/organization-report.json`, and the report's one hard rule held over every spoken and
//! seen claim of that folder.

use std::collections::BTreeSet;
use std::path::Path;

use confined_files::VaultRoot;
use organization_documents::{organization_report, read_folder, Basis, FolderRead};

fn fixture_folder() -> FolderRead {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    VaultRoot::open(&folder_path)
        .map(|root| read_folder(&root))
        .unwrap_or_default()
}

#[test]
fn the_fixture_folders_report_is_the_golden_file() {
    let report =
        serde_json::to_value(organization_report(&fixture_folder(), "2026-11-25")).unwrap();
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-report.json")).unwrap();
    assert_eq!(report, golden);
}

#[test]
fn no_quote_of_a_spoken_or_seen_claim_and_no_source_only_they_cite_is_in_the_fixture_folders_report(
) {
    let folder = fixture_folder();
    let report = serde_json::to_string(&organization_report(&folder, "2026-11-25")).unwrap();
    let claims = || {
        folder
            .documents
            .iter()
            .flat_map(|read| &read.judgement.claims)
    };
    let spoken = || claims().filter(|claim| claim.basis != Basis::Written);
    let written_sources: BTreeSet<&str> = claims()
        .filter(|claim| claim.basis == Basis::Written)
        .map(|claim| claim.source.as_str())
        .collect();
    let quotes: BTreeSet<&str> = spoken().map(|claim| claim.quote.as_str()).collect();
    let sources: BTreeSet<&str> = spoken()
        .map(|claim| claim.source.as_str())
        .filter(|source| !written_sources.contains(source))
        .collect();
    assert!(
        quotes.len() > 10 && sources.len() == 2,
        "{quotes:?} {sources:?}"
    );
    for quote in quotes {
        assert!(!report.contains(quote), "{quote}");
    }
    for source in sources {
        let name = source.rsplit('/').next().unwrap_or(source);
        assert!(!report.contains(name), "{source}");
    }
}
