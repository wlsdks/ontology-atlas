//! The report of the committed fixture folder, today 2026-11-25, held to
//! `fixtures/organization-report.json`, and the report's one hard rule held over every spoken and
//! seen claim of that folder and every file one cites.

#[path = "support/day.rs"]
mod day;

use std::collections::BTreeSet;
use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{Basis, FolderRead, organization_report, read_folder};

fn fixture_folder() -> FolderRead {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    VaultRoot::open(&folder_path)
        .map(|root| read_folder(&root))
        .unwrap_or_default()
}

#[test]
fn the_fixture_folders_report_is_the_golden_file() {
    let report =
        serde_json::to_value(organization_report(&fixture_folder(), &day("2026-11-25"))).unwrap();
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-report.json")).unwrap();
    assert_eq!(report, golden);
}

#[test]
fn no_quote_of_a_spoken_or_seen_claim_and_no_source_they_cite_is_in_the_fixture_folders_report() {
    let folder = fixture_folder();
    let report = serde_json::to_string(&organization_report(&folder, &day("2026-11-25"))).unwrap();
    let claims = || {
        folder
            .documents
            .iter()
            .flat_map(|read| &read.judgement.claims)
    };
    let spoken = || claims().filter(|claim| claim.basis != Basis::Written);
    let quotes: BTreeSet<&str> = spoken().map(|claim| claim.quote.as_str()).collect();
    let sources: BTreeSet<&str> = spoken().map(|claim| claim.source.as_str()).collect();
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

const MEASURES_TODAY: &str = "2026-12-20";

fn measures_folder() -> FolderRead {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/measures-folder");
    VaultRoot::open(&folder_path)
        .map(|root| read_folder(&root))
        .unwrap_or_default()
}

fn measures_report() -> serde_json::Value {
    serde_json::to_value(organization_report(
        &measures_folder(),
        &day(MEASURES_TODAY),
    ))
    .expect("the report is JSON")
}

/// The line of the measure named `name`.
fn line<'a>(report: &'a serde_json::Value, name: &str) -> &'a serde_json::Value {
    report
        .get("measures")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .find(|line| line.get("name").and_then(serde_json::Value::as_str) == Some(name))
        .expect("the measure has a line")
}

#[test]
fn the_measures_fixture_folders_report_is_its_golden_file() {
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-report-measures.json")).unwrap();
    assert_eq!(measures_report(), golden);
}

#[test]
fn a_measure_line_runs_from_baseline_to_latest_and_cites_its_written_target_and_counts_the_rest() {
    let report = measures_report();
    let days = line(&report, "days to decide a claim");
    assert_eq!(days["goal"]["slug"], "organization/goals/faster-decisions");
    assert_eq!(
        (&days["baseline"]["value"], &days["baseline"]["when"]),
        (&serde_json::json!(14), &serde_json::json!("2026-11-10"))
    );
    assert_eq!(
        (&days["latest"]["value"], &days["latest"]["when"]),
        (&serde_json::json!(11.2), &serde_json::json!("2026-12-19"))
    );
    // Each value says how it is known, so a said baseline and a seen latest value read as two
    // accounts, not as a change from one to the other.
    assert_eq!(
        (&days["baseline"]["basis"], &days["latest"]["basis"]),
        (&serde_json::json!("said"), &serde_json::json!("seen"))
    );
    assert_eq!(days["target"]["bound"], "at_most");
    assert_eq!(
        (&days["verdict"], &days["gap"]),
        (&serde_json::json!("not-yet"), &serde_json::json!(1.2))
    );
    // The written target is quoted with its file; the said baseline and the seen latest value are
    // a count and a day each, without their words or their files.
    assert_eq!(days["written"].as_array().unwrap().len(), 1);
    assert_eq!(
        days["written"][0]["source"],
        "sources/2026-11-09-kickoff.md"
    );
    assert_eq!(
        days["written"][0]["quote"],
        "decide within 10 days by the end of January"
    );
    assert_eq!(
        days["said"],
        serde_json::json!({ "count": 1, "latest": "2026-11-10" })
    );
    assert_eq!(
        days["seen"],
        serde_json::json!({ "count": 1, "latest": "2026-12-19" })
    );
    // The neighbour: one value alone has no latest.
    let same_day = line(&report, "answered the same day");
    assert!(same_day["latest"].is_null());
    assert_eq!(same_day["baseline"]["value"], 52);
}

#[test]
fn a_measure_that_cannot_say_is_a_line_with_its_reason_and_one_with_no_value_is_counted_out() {
    let report = measures_report();
    let hours = line(&report, "hours to first answer");
    assert_eq!(hours["verdict"], "cannot-say");
    assert_eq!(
        hours["reason"],
        serde_json::json!({ "kind": "definitions-differ" })
    );
    let same_day = line(&report, "answered the same day");
    assert_eq!(
        same_day["reason"],
        serde_json::json!({ "kind": "one-reading" })
    );
    // The neighbour: a verdict that can say carries no reason.
    assert!(line(&report, "claims waiting over 30 days")["reason"].is_null());

    let names: Vec<&str> = report["measures"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(|line| line["name"].as_str())
        .collect();
    assert!(
        !names.contains(&"complaints passed to finance"),
        "{names:?}"
    );
    assert_eq!(names.len(), 8);
    assert_eq!(report["leftOut"]["measuresWithoutValue"], 1);
}

#[test]
fn a_measure_lines_counted_claims_join_the_spoken_ones_left_out_and_no_spoken_words_appear() {
    let folder = measures_folder();
    let report = organization_report(&folder, &day(MEASURES_TODAY));
    let counted: usize = report
        .measures
        .iter()
        .flat_map(|line| line.said.iter().chain(&line.seen))
        .map(|heard| heard.count)
        .sum();
    assert!(counted > 0);
    assert_eq!(report.left_out.spoken, counted);
    let json = serde_json::to_string(&report).unwrap();
    let lines = serde_json::to_string(&report.measures).unwrap();
    let spoken = folder
        .documents
        .iter()
        .flat_map(|read| &read.judgement.measure_claims)
        .filter(|claim| claim.claim.basis != Basis::Written);
    for claim in spoken {
        assert!(!json.contains(&claim.claim.quote), "{}", claim.claim.quote);
        let name = claim.claim.source.rsplit('/').next().unwrap_or_default();
        assert!(!json.contains(name), "{name}");
        if let Some(by) = &claim.claim.by {
            assert!(!lines.contains(by.as_str()), "{by}");
        }
    }
    // A baseline caution in the report never names the role that said it.
    assert!(!lines.contains("Claims team lead"));
}
