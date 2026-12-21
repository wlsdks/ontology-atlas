//! The measures of the committed fixture folder `fixtures/measures-folder`, today 2026-12-20, held
//! to `fixtures/organization-measures.json`: the answer the Measures screen can be pointed at.
//! Between them its goals give every verdict and every caution.

#[path = "support/day.rs"]
mod day;

use std::collections::BTreeSet;
use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{FolderRead, organization_measures, read_folder};

const TODAY: &str = "2026-12-20";

fn fixture_folder() -> FolderRead {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/measures-folder");
    VaultRoot::open(&folder_path)
        .map(|root| read_folder(&root))
        .unwrap_or_default()
}

fn answer() -> serde_json::Value {
    serde_json::to_value(organization_measures(&fixture_folder(), &day(TODAY)))
        .expect("the answer is JSON")
}

#[test]
fn the_fixture_folder_reads_without_a_problem() {
    let folder = fixture_folder();
    let problems: Vec<_> = folder
        .documents
        .iter()
        .flat_map(|read| &read.judgement.problems)
        .collect();
    assert_eq!(folder.documents.len(), 6);
    assert!(problems.is_empty(), "{problems:?}");
    assert!(folder.unreadable.is_empty());
}

#[test]
fn the_fixture_folders_measures_are_the_golden_file() {
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-measures.json")).unwrap();
    assert_eq!(answer(), golden);
}

#[test]
fn between_them_the_fixtures_goals_give_every_verdict_and_every_caution() {
    let answer = answer();
    let measures: Vec<&serde_json::Value> = answer["goals"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|goal| goal["measures"].as_array().into_iter().flatten())
        .collect();
    let kinds = |path: &dyn Fn(&serde_json::Value) -> Vec<String>| -> BTreeSet<String> {
        measures.iter().flat_map(|measure| path(measure)).collect()
    };
    let verdicts = kinds(&|measure| {
        vec![
            measure["verdict"]["kind"]
                .as_str()
                .unwrap_or_default()
                .to_string(),
        ]
    });
    let cautions = kinds(&|measure| {
        measure["cautions"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|caution| caution["kind"].as_str().unwrap_or_default().to_string())
            .collect()
    });
    let every = |names: &[&str]| -> BTreeSet<String> {
        names.iter().map(|name| (*name).to_string()).collect()
    };
    assert_eq!(
        verdicts,
        every(&[
            "no-readings",
            "no-target",
            "not-yet",
            "not-read-since",
            "met",
            "not-met",
            "cannot-say"
        ])
    );
    assert_eq!(
        cautions,
        every(&[
            "not-defined",
            "definitions-differ",
            "targets-differ",
            "definition-changed",
            "one-reading",
            "baseline-said",
            "readings-differ",
            "small-sample",
            "no-balance"
        ])
    );
    assert_eq!(
        answer["goalsWithout"],
        serde_json::json!([{ "slug": "organization/goals/payout-total", "title": "Hold total payouts" }])
    );
}
