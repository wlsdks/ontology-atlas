//! A goal's measure claims are left out of every other answer: the committed fixture folder's
//! overview, report, brief before a meeting, deliverables, org chart and map are byte-equal before
//! and after its goal gains a definition, a reading and a target
//! (`docs/specs/2026-12-05-organization-measures.md`, acceptance criterion 3). The report is equal
//! but for its own measures section, the claims it rests on and the spoken claims that section
//! counts; and the privacy rule reads every claim's raw words: a said or seen measure claim citing
//! a file hides that file's name in the report.

#![expect(
    clippy::disallowed_methods,
    reason = "this test copies the fixture folder into a temporary one and edits a goal there"
)]

#[path = "support/day.rs"]
mod day;

use std::fs;
use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{
    FolderRead, deliverables, meeting_brief, organization_chart, organization_graph,
    organization_measures, organization_report, overview, read_folder,
};

const TODAY: &str = "2026-11-25";
const GOAL: &str = "organization/goals/faster-refunds.md";

const MEASURE_CLAIMS: &str = r#"  - says: measure
    name: days to pay a refund
    value: "calendar days from the request to the payment"
    unit: days
    basis: seen
    when: 2026-11-20
    source: sources/2026-11-20-shadowing.md
    quote: "Watched a refund go through: it took 9 days from request to payment."
  - says: reading
    name: days to pay a refund
    value: "9"
    sample: 1
    basis: seen
    when: 2026-11-20
    source: sources/2026-11-20-shadowing.md
    quote: "Watched a refund go through: it took 9 days from request to payment."
  - says: at_most
    name: Days to pay a refund
    value: "7"
    judged: 2027-01-31
    basis: said
    by: organization/roles/claims-team-lead
    when: 2026-11-12
    source: sources/2026-11-12-finance-meeting.md
    quote: "Claims lead: My team wants refunds paid faster."
"#;

fn copy_folder(from: &Path, to: &Path) {
    for entry in fs::read_dir(from).expect("the fixture folder lists") {
        let entry = entry.expect("an entry of the fixture folder");
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            fs::create_dir_all(&target).expect("a folder is made");
            copy_folder(&entry.path(), &target);
        } else {
            fs::copy(entry.path(), &target).expect("a file is copied");
        }
    }
}

fn read(root: &Path) -> FolderRead {
    read_folder(&VaultRoot::open(root).expect("the copied folder opens"))
}

/// The report as JSON without what measure claims add to it on purpose: its measures section,
/// the claims it rests on, and the spoken claims that section counts among those left out.
fn report_without_measures(folder: &FolderRead) -> String {
    let mut report =
        serde_json::to_value(organization_report(folder, &day(TODAY))).expect("the report is JSON");
    let counted: u64 = report
        .get("measures")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .flat_map(|line| [line.get("said"), line.get("seen")])
        .filter_map(|heard| heard?.get("count")?.as_u64())
        .sum();
    if let Some(spoken) = report
        .get_mut("leftOut")
        .and_then(|left_out| left_out.get_mut("spoken"))
    {
        *spoken = serde_json::json!(spoken.as_u64().unwrap_or_default() - counted);
    }
    if let Some(map) = report.as_object_mut() {
        map.remove("measures");
        map.remove("basis");
    }
    report.to_string()
}

/// Every answer but the measures', each as the JSON the app receives.
fn answers(folder: &FolderRead) -> Vec<(&'static str, String)> {
    let room = [
        "organization/roles/claims-team-lead".to_string(),
        "organization/roles/finance-lead".to_string(),
    ];
    let json = |value: serde_json::Result<String>| value.expect("every answer is JSON");
    vec![
        (
            "overview",
            json(serde_json::to_string(&overview(folder, &day(TODAY)))),
        ),
        ("report", report_without_measures(folder)),
        (
            "meeting brief",
            json(serde_json::to_string(&meeting_brief(
                folder,
                &room,
                &day(TODAY),
            ))),
        ),
        (
            "deliverables",
            json(serde_json::to_string(&deliverables(folder, &day(TODAY)))),
        ),
        (
            "org chart",
            json(serde_json::to_string(&organization_chart(
                folder,
                &day(TODAY),
            ))),
        ),
        (
            "map",
            json(serde_json::to_string(&organization_graph(
                folder,
                &day(TODAY),
            ))),
        ),
    ]
}

#[test]
fn a_goal_gaining_measure_claims_changes_no_other_answer_by_a_byte() {
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    let root = tempfile::tempdir().unwrap();
    copy_folder(&fixture, root.path());
    let before = read(root.path());
    assert!(organization_measures(&before, &day(TODAY)).goals.is_empty());

    let goal_path = root.path().join(GOAL);
    let text = fs::read_to_string(&goal_path).unwrap();
    let with_measures = text.replacen(
        "---\n\n## Summary",
        &format!("{MEASURE_CLAIMS}---\n\n## Summary"),
        1,
    );
    assert_ne!(with_measures, text);
    fs::write(&goal_path, with_measures).unwrap();
    let after = read(root.path());

    let goal = after
        .documents
        .iter()
        .find(|read| format!("{}.md", read.slug) == GOAL)
        .unwrap();
    assert_eq!(goal.judgement.problems, []);
    assert_eq!(goal.judgement.measure_claims.len(), 3);
    let measures = organization_measures(&after, &day(TODAY));
    assert_eq!(measures.goals.len(), 1);
    assert_eq!(measures.goals[0].measures.len(), 1);

    for ((name, before), (_, after)) in answers(&before).into_iter().zip(answers(&after)) {
        assert!(
            before == after,
            "the {name} changed when the goal gained measures"
        );
    }
    // What the report adds on purpose: the measure's line, whose said target and seen value are
    // counted among the spoken claims left out.
    let report = organization_report(&after, &day(TODAY));
    assert_eq!(report.measures.len(), 1);
    assert_eq!(
        report.left_out.spoken,
        organization_report(&before, &day(TODAY)).left_out.spoken + 2
    );

    // The neighbour: the same reading written as a fact is an answer, and the overview shows it.
    let as_fact = MEASURE_CLAIMS
        .split("  - says: ")
        .find(|claim| claim.starts_with("reading"))
        .map(|claim| format!("  - says: {}", claim.replacen("reading", "fact", 1)))
        .unwrap()
        .replace("    sample: 1\n", "");
    fs::write(
        &goal_path,
        text.replacen(
            "---\n\n## Summary",
            &format!("{as_fact}---\n\n## Summary"),
            1,
        ),
    )
    .unwrap();
    let with_a_fact = read(root.path());
    let (name, before_overview) = answers(&before).remove(0);
    let (_, fact_overview) = answers(&with_a_fact).remove(0);
    assert_eq!(name, "overview");
    assert_ne!(before_overview, fact_overview);
    assert!(fact_overview.contains("fact:days to pay a refund"));
}

/// Every `"source"` of `value` that names `file`, made null: what the report's privacy rule does
/// to a file a said or seen claim cites.
fn withheld(value: &mut serde_json::Value, file: &str) {
    match value {
        serde_json::Value::Object(map) => {
            for (key, inner) in map.iter_mut() {
                if key == "source" && inner.as_str() == Some(file) {
                    *inner = serde_json::Value::Null;
                } else {
                    withheld(inner, file);
                }
            }
        }
        serde_json::Value::Array(items) => items.iter_mut().for_each(|item| withheld(item, file)),
        _ => {}
    }
}

#[test]
fn a_seen_reading_citing_a_file_only_written_claims_cited_hides_that_file_in_the_report_alone() {
    const MANUAL: &str = "sources/2025-06-01-claims-manual.md";
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/folder");
    let root = tempfile::tempdir().unwrap();
    copy_folder(&fixture, root.path());
    let before = read(root.path());

    let goal_path = root.path().join(GOAL);
    let text = fs::read_to_string(&goal_path).unwrap();
    let reading = format!(
        "  - says: reading\n    name: days to approve a refund\n    value: \"2\"\n    basis: seen\n    when: 2025-06-01\n    source: {MANUAL}\n    quote: \"A refund approval takes 2 days.\"\n"
    );
    fs::write(
        &goal_path,
        text.replacen(
            "---\n\n## Summary",
            &format!("{reading}---\n\n## Summary"),
            1,
        ),
    )
    .unwrap();
    let after = read(root.path());
    assert_eq!(organization_measures(&after, &day(TODAY)).goals.len(), 1);

    for ((name, before), (_, after)) in answers(&before).into_iter().zip(answers(&after)) {
        if name != "report" {
            assert!(before == after, "the {name} changed");
            continue;
        }
        assert!(
            before.contains(MANUAL),
            "the report named the manual before"
        );
        assert!(!after.contains(MANUAL), "the report still names the manual");
        let mut expected: serde_json::Value = serde_json::from_str(&before).unwrap();
        withheld(&mut expected, MANUAL);
        let after: serde_json::Value = serde_json::from_str(&after).unwrap();
        assert_eq!(
            after, expected,
            "the report changed beyond the withheld file"
        );
    }
}
