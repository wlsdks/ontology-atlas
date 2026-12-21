//! The brief before a meeting of the committed fixture folder for a room of its claims team lead
//! and its finance lead, today 2026-11-25, held to
//! `fixtures/meeting-brief-claims-lead-and-finance-lead.json`.

#[path = "support/day.rs"]
mod day;

use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{meeting_brief, read_folder};

#[test]
fn the_fixture_folders_brief_for_the_claims_lead_and_the_finance_lead_is_the_golden_file() {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    let folder = read_folder(&VaultRoot::open(&folder_path).unwrap());
    let room = [
        "organization/roles/claims-team-lead".to_string(),
        "organization/roles/finance-lead".to_string(),
    ];
    let brief = serde_json::to_value(meeting_brief(&folder, &room, &day("2026-11-25"))).unwrap();
    let golden: serde_json::Value = serde_json::from_str(include_str!(
        "fixtures/meeting-brief-claims-lead-and-finance-lead.json"
    ))
    .unwrap();
    assert_eq!(brief, golden);
}
