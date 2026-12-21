//! The deliverables of the committed fixture folder, today 2026-11-25, held to their golden
//! files: the list, and each document the same read judged.

#[path = "support/day.rs"]
mod day;

use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{FolderRead, deliverables, read_folder};

fn fixture_folder() -> FolderRead {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    VaultRoot::open(&folder_path)
        .map(|root| read_folder(&root))
        .unwrap_or_default()
}

fn golden(text: &str) -> serde_json::Value {
    serde_json::from_str(text).unwrap_or_default()
}

#[test]
fn the_fixture_folders_deliverables_are_the_golden_files() {
    let folder = fixture_folder();
    let read = deliverables(&folder, &day("2026-11-25"));
    let list = serde_json::to_value(&read.items).unwrap();
    assert_eq!(
        list,
        golden(include_str!("fixtures/deliverables.json"))["items"]
    );
    let listed: Vec<&str> = read.items.iter().map(|item| item.path.as_str()).collect();
    let judged: Vec<&str> = read
        .documents
        .iter()
        .map(|found| found.path.as_str())
        .collect();
    assert_eq!(listed, judged);
    for (path, expected) in [
        (
            "deliverables/2026-11-25-weekly.md",
            include_str!("fixtures/deliverable-2026-11-25-weekly.json"),
        ),
        (
            "deliverables/2026-11-20-scope.md",
            include_str!("fixtures/deliverable-2026-11-20-scope.json"),
        ),
        (
            "deliverables/2026-11-22-field-note.md",
            include_str!("fixtures/deliverable-2026-11-22-field-note.json"),
        ),
    ] {
        let found =
            serde_json::to_value(read.documents.iter().find(|found| found.path == path)).unwrap();
        assert_eq!(found, golden(expected), "{path}");
    }
}

#[test]
fn between_them_the_fixtures_deliverables_carry_every_mark_and_both_flags() {
    let folder = fixture_folder();
    let lines: Vec<serde_json::Value> = deliverables(&folder, &day("2026-11-25"))
        .documents
        .into_iter()
        .flat_map(|found| found.sections)
        .flat_map(|section| section.lines)
        .map(|line| serde_json::to_value(line).unwrap())
        .collect();
    for mark in ["unsupported", "gone", "unsettled", "said", "seen", "paper"] {
        assert!(lines.iter().any(|line| line["mark"] == mark), "{mark}");
    }
    assert!(
        lines
            .iter()
            .any(|line| !line["numbersNotFound"].as_array().unwrap().is_empty())
    );
    assert!(lines.iter().any(|line| line["carriesSpeakerWords"] == true));
}
