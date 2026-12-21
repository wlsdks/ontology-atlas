//! The org chart of the committed fixture folder, today 2026-11-25, held to
//! `fixtures/organization-chart.json`.

#[path = "support/day.rs"]
mod day;

use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{organization_chart, read_folder};

#[test]
fn the_fixture_folders_org_chart_is_the_golden_file() {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    let folder = read_folder(&VaultRoot::open(&folder_path).unwrap());
    let chart = serde_json::to_value(organization_chart(&folder, &day("2026-11-25"))).unwrap();
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-chart.json")).unwrap();
    assert_eq!(chart, golden);
}
