//! The organization map's graph of the committed fixture folder, today 2026-11-25, held to
//! `fixtures/organization-map.json`.

use std::path::Path;

use confined_files::VaultRoot;
use organization_documents::{organization_graph, read_folder};

#[test]
fn the_fixture_folders_organization_map_graph_is_the_golden_file() {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    let folder = read_folder(&VaultRoot::open(&folder_path).unwrap());
    let graph = serde_json::to_value(organization_graph(&folder, "2026-11-25")).unwrap();
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-map.json")).unwrap();
    assert_eq!(graph, golden);
}
