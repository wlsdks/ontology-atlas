//! The committed English fixture folder, read by the crate, against the reference model's answer
//! on the same folder (`fixtures/reference-signals.json`, written by the lead's model with today
//! 2026-11-25).

#[path = "support/day.rs"]
mod day;

#[path = "support/signal_facts.rs"]
mod signal_facts;

use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{overview, read_folder};

const TODAY: &str = "2026-11-25";

#[test]
fn the_fixture_folder_gives_the_signals_the_reference_model_gives() {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    let root = VaultRoot::open(&folder_path).unwrap();
    let folder = read_folder(&root);
    let answer = overview(&folder, &day(TODAY));
    let reference: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/reference-signals.json")).unwrap();
    let expected = signal_facts::reference_facts(&reference);
    let found = signal_facts::crate_facts(&folder, &answer);
    assert_eq!(
        signal_facts::differences(&expected, &found),
        Vec::<String>::new()
    );
    for list in [
        "accountsDiffer",
        "paperOutOfDate",
        "secondhand",
        "notKnown",
        "openQuestions",
        "pastDue",
    ] {
        assert!(!found[list].is_empty(), "the fixture exercises {list}");
    }
    assert_eq!(
        (answer.documents_read, answer.documents_unreadable),
        (15, 0)
    );
    assert!(answer.sources_unread.is_empty());
}

#[test]
fn the_overview_lists_answers_standing_first_with_titles_for_links() {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    let folder = read_folder(&VaultRoot::open(&folder_path).unwrap());
    let value = serde_json::to_value(overview(&folder, &day(TODAY))).unwrap();
    let documents = value["documents"].as_array().unwrap();
    let slugs: Vec<&str> = documents
        .iter()
        .map(|document| document["slug"].as_str().unwrap())
        .collect();
    let mut sorted = slugs.clone();
    sorted.sort_unstable();
    assert_eq!(slugs, sorted);
    let database = documents
        .iter()
        .find(|document| document["slug"] == "organization/systems/claims-db")
        .unwrap();
    let answers = &database["relations"][0]["answers"];
    assert_eq!(database["relations"][0]["says"], "owned_by");
    assert_eq!(answers[0]["to"], "organization/roles/claims-team-lead");
    assert_eq!(answers[0]["answer"], "Claims team lead");
    assert_eq!(answers[0]["standing"], true);
    assert_eq!(answers[1]["retired"], "ended");
    assert_eq!(answers[1]["claims"][0]["quoteChecked"], true);
}
