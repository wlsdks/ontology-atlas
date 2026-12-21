//! The organization map of the committed fixture folder, today 2026-11-25: its graph held to
//! `fixtures/organization-map.json`, and its placed map to the end-to-end bridge stub's answer.
//! Also the map of a folder that holds no document.

#![expect(
    clippy::disallowed_methods,
    reason = "this test plants a temporary folder, and rewrites the bridge stub's answer on request"
)]

#[path = "support/day.rs"]
mod day;

use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::organization_map::place;
use organization_documents::{organization_graph, read_folder};

#[test]
fn the_fixture_folders_organization_map_graph_is_the_golden_file() {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    let folder = read_folder(&VaultRoot::open(&folder_path).unwrap());
    let graph = serde_json::to_value(organization_graph(&folder, &day("2026-11-25"))).unwrap();
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-map.json")).unwrap();
    assert_eq!(graph, golden);
}

/// The fixture folder's whole map on its day is the bridge stub's answer
/// (`tests/e2e/organization/fixture-map.json`). `ATLAS_WRITE_FIXTURE_MAP=1` rewrites the file.
#[test]
fn the_fixture_folders_map_is_the_bridge_stubs_answer() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let vault =
        VaultRoot::open(&root.join("tests/fixtures/folder")).expect("fixture folder opened");
    let map = place(
        organization_graph(&read_folder(&vault), &day("2026-11-25")),
        &[],
    )
    .expect("placed");
    let answer = serde_json::to_value(&map).expect("serialised");
    let text = serde_json::to_string_pretty(&answer).expect("printed") + "\n";
    if std::env::var_os("ATLAS_WRITE_FIXTURE_MAP").is_some() {
        let file = root.join("../../../tests/e2e/organization/fixture-map.json");
        std::fs::write(&file, &text).expect("fixture map written");
    }
    // Compared as text, so every coordinate is the same double to the last digit.
    assert_eq!(
        text,
        include_str!("../../../../tests/e2e/organization/fixture-map.json")
    );
}

#[test]
fn a_folder_holding_only_its_template_and_log_answers_an_empty_map() {
    let root_temp = tempfile::tempdir().expect("a temporary folder");
    let root = root_temp.path().join("atlas-organization-map-empty");
    let organization = root.join("organization");
    std::fs::create_dir_all(&organization).expect("folder made");
    std::fs::write(
        organization.join("_template.md"),
        "---\ntype: role\ntitle: Template\n---\n",
    )
    .expect("template written");
    std::fs::write(organization.join("_log.md"), "# Read log\n").expect("log written");
    let vault = VaultRoot::open(&root).expect("folder opened");
    let map = place(
        organization_graph(&read_folder(&vault), &day("2026-12-05")),
        &[],
    );
    std::fs::remove_dir_all(&root).expect("folder removed");
    let map = map.expect("an empty folder is not a failure");
    let answer = serde_json::to_value(&map).expect("serialised");
    assert_eq!(answer["documents"], serde_json::json!([]));
    assert_eq!(answer["links"], serde_json::json!([]));
    assert_eq!(
        answer["extent"],
        serde_json::json!({ "minX": 0.0, "minY": 0.0, "maxX": 0.0, "maxY": 0.0 })
    );
}
