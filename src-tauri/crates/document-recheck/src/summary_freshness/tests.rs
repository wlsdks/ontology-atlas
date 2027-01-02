use std::cell::Cell;
use std::path::Path;

use serde_json::Value;

use super::{
    MAX_FRESHNESS_SLUGS, NewestRequests, SummaryFreshnessAnswer, days_behind, judge,
    requested_slugs, summary_freshness,
};
use granted_vault::{EnforcedScope, GrantedVault};
use test_folder::TestFolder;

/// `base` of the table, in seconds since the epoch, as Git takes a date.
const TABLE_BASE_S: i64 = 1_785_542_400;
const DAY_S: i64 = 86_400;

fn table() -> Value {
    let table: Value = serde_json::from_str(include_str!(
        "../../../../../tests/fixtures/summary-freshness-cases.json"
    ))
    .unwrap();
    assert_eq!(
        table["base"], "2026-08-01T00:00:00Z",
        "TABLE_BASE_S names it"
    );
    table
}

fn git(root: &Path, day: i64, args: &[&str]) {
    let at = format!("@{} +0000", TABLE_BASE_S + day * DAY_S);
    let out = std::process::Command::new("git")
        .args(args)
        .current_dir(root)
        .env("GIT_AUTHOR_DATE", &at)
        .env("GIT_COMMITTER_DATE", &at)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

fn note(slug: &str, kind: &str, body: &str, children: &[&str]) -> String {
    let list = if children.is_empty() {
        String::new()
    } else {
        format!("\ncapabilities: [{}]", children.join(", "))
    };
    format!("---\nslug: {slug}\nkind: {kind}{list}\n---\n{body}\n")
}

/// A step of the table as its file: [`note`], with the children as a block list when `list` is
/// `block`, CRLF line endings when `lineEnd` is `crlf`, and a byte-order mark when `bom` is true.
fn step_text(slug: &str, kind: &str, step: &Value) -> String {
    let children = strings(&step["children"]);
    let body = step["body"].as_str().unwrap();
    let mut text = if step["list"] == "block" && !children.is_empty() {
        let items: Vec<String> = children
            .iter()
            .map(|child| format!("  - {child}"))
            .collect();
        format!(
            "---\nslug: {slug}\nkind: {kind}\ncapabilities:\n{}\n---\n{body}\n",
            items.join("\n")
        )
    } else {
        note(slug, kind, body, &children)
    };
    if step["lineEnd"] == "crlf" {
        text = text.replace('\n', "\r\n");
    }
    if step["bom"] == true {
        text.insert(0, '\u{feff}');
    }
    text
}

fn strings(value: &Value) -> Vec<&str> {
    value
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item.as_str().unwrap())
        .collect()
}

/// A fresh repository holding the vault at its top, with one commit per step of `timeline`. A
/// step that writes the same bytes again is a commit that leaves the file out of its history,
/// as Git can record no other.
fn replayed(label: &str, slug: &str, kind: &str, timeline: &[Value]) -> TestFolder {
    let root = TestFolder::canonical(label);
    test_git_settings::repository(&root, &test_git_settings::TESTER);
    let file = format!("{slug}.md");
    std::fs::create_dir_all(root.join(&file).parent().unwrap()).unwrap();
    for step in timeline {
        let day = step["day"].as_i64().unwrap();
        std::fs::write(root.join(&file), step_text(slug, kind, step)).unwrap();
        git(&root, day, &["add", "--", &file]);
        git(
            &root,
            day,
            &["commit", "-q", "--allow-empty", "-m", &format!("day {day}")],
        );
    }
    root
}

fn asked(root: &TestFolder, slug: &str) -> SummaryFreshnessAnswer {
    let _scope = EnforcedScope::granting(std::slice::from_ref(root));
    summary_freshness(
        root.to_string_lossy().to_string(),
        vec![slug.to_string()],
        1,
    )
    .unwrap()
}

/// How the command's answer for one case differs from the verdict the table records, if it does.
fn difference_from_record(case: &Value, answer: &SummaryFreshnessAnswer) -> Option<String> {
    if !answer.checked || !answer.unavailable.is_empty() {
        return Some(format!("not judged: {answer:?}"));
    }
    let recorded = &case["verdict"];
    if recorded.is_null() {
        return (!answer.verdicts.is_empty())
            .then(|| format!("no verdict, got {:?}", answer.verdicts));
    }
    let [verdict] = answer.verdicts.as_slice() else {
        return Some(format!("one verdict, got {:?}", answer.verdicts));
    };
    let timeline = case["timeline"].as_array().unwrap();
    let mut members = strings(&timeline.last().unwrap()["children"]);
    members.dedup();
    let expected = (
        recorded["slug"].as_str().unwrap(),
        recorded["behindByMs"].as_i64().unwrap(),
        days_behind(verdict.behind_by_ms),
        members.len(),
    );
    let got = (
        verdict.slug.as_str(),
        verdict.behind_by_ms,
        verdict.days_behind,
        verdict.child_count,
    );
    (got != expected).then(|| format!("expected {expected:?}, got {got:?}"))
}

#[test]
fn every_recorded_summary_freshness_case_is_judged_as_recorded() {
    let table = table();
    let slug = table["slug"].as_str().unwrap();
    let mut differences = Vec::new();
    for (index, case) in table["cases"].as_array().unwrap().iter().enumerate() {
        let root = replayed(
            &format!("summary-freshness-case-{index}"),
            slug,
            case["kind"].as_str().unwrap(),
            case["timeline"].as_array().unwrap(),
        );
        if let Some(difference) = difference_from_record(case, &asked(&root, slug)) {
            differences.push(format!("{}: {difference}", case["name"].as_str().unwrap()));
        }
    }
    assert!(differences.is_empty(), "{differences:#?}");
}

/// The page judged a summary by its newest commit alone; this rule reads the kind and members
/// from the file on disk and the two clocks from the history. A member added and not committed
/// moves no clock, so the verdict and its lag stand, and it is counted among the members.
#[test]
fn a_membership_edit_not_yet_committed_moves_no_clock_but_is_counted() {
    let slug = "domains/sample";
    let timeline: Vec<Value> = serde_json::from_str(
        r#"[
            { "day": 0, "body": "covers alpha", "children": ["capabilities/alpha"] },
            { "day": 10, "body": "covers alpha", "children": ["capabilities/alpha", "capabilities/beta"] }
        ]"#,
    )
    .unwrap();
    let root = replayed("summary-freshness-uncommitted", slug, "domain", &timeline);
    std::fs::write(
        root.join(format!("{slug}.md")),
        note(
            slug,
            "domain",
            "covers alpha",
            &[
                "capabilities/alpha",
                "capabilities/beta",
                "capabilities/gamma",
            ],
        ),
    )
    .unwrap();
    let answer = asked(&root, slug);
    let [verdict] = answer.verdicts.as_slice() else {
        panic!("one verdict, got {:?}", answer.verdicts);
    };
    assert_eq!(verdict.behind_by_ms, 10 * DAY_S * 1000);
    assert_eq!(verdict.days_behind, 10);
    assert_eq!(verdict.body_changed_at, "2026-08-01T00:00:00.000Z");
    assert_eq!(verdict.membership_changed_at, "2026-08-11T00:00:00.000Z");
    assert_eq!(
        verdict.child_count, 3,
        "the page's newest-commit rule counted 2"
    );
}

#[test]
fn a_folder_outside_git_is_not_checked_and_a_note_without_history_is_unavailable() {
    let outside = TestFolder::canonical("summary-freshness-outside");
    std::fs::create_dir_all(outside.join("domains")).unwrap();
    std::fs::write(
        outside.join("domains/shop.md"),
        note("domains/shop", "domain", "text", &["a"]),
    )
    .unwrap();
    assert_eq!(
        asked(&outside, "domains/shop"),
        SummaryFreshnessAnswer::default()
    );

    let unborn = TestFolder::canonical("summary-freshness-unborn");
    test_git_settings::repository(&unborn, &[]);
    std::fs::create_dir_all(unborn.join("domains")).unwrap();
    std::fs::write(
        unborn.join("domains/shop.md"),
        note("domains/shop", "domain", "text", &["a"]),
    )
    .unwrap();
    let answer = asked(&unborn, "domains/shop");
    assert!(answer.checked);
    assert!(answer.verdicts.is_empty());
    assert_eq!(answer.unavailable, ["domains/shop"]);
}

/// A shallow clone that ends at a commit already holding the note says neither when its description
/// was written nor when its list changed: the note is named, not left out as if it were fresh.
#[test]
fn a_summary_older_than_a_shallow_clone_is_named_as_not_told() {
    let slug = "domains/shop";
    // `plain`: Git for Windows takes no `\\?\` path as an address and makes no folder under one.
    let whole = TestFolder::plain("summary-freshness-whole");
    test_git_settings::repository(&whole, &test_git_settings::TESTER);
    std::fs::create_dir_all(whole.join("domains")).unwrap();
    for (day, children) in [(1, vec!["a"]), (5, vec!["a", "b"])] {
        std::fs::write(
            whole.join("domains/shop.md"),
            note(slug, "domain", "text", &children),
        )
        .unwrap();
        git(&whole, day, &["add", "--", "domains/shop.md"]);
        git(&whole, day, &["commit", "-q", "-m", "shop"]);
    }
    let told = asked(&whole, slug);
    assert_eq!((told.verdicts.len(), told.cut_short.len()), (1, 0));

    let clone = TestFolder::plain("summary-freshness-shallow");
    let address = format!("file://{}", whole.to_string_lossy());
    git(&clone, 6, &["clone", "-q", "--depth", "1", &address, "."]);
    let untold = asked(&clone, slug);
    assert!(untold.checked && untold.verdicts.is_empty() && untold.unavailable.is_empty());
    assert_eq!(untold.cut_short, [slug]);
}

/// A vault folder Git cannot name (here a line break in its name) is not checked: the history
/// of the note at the repository's top, which a stale note of the same name holds, is not its own.
#[cfg(unix)]
#[test]
fn a_vault_git_cannot_name_is_not_checked_rather_than_judged_by_the_repository_top() {
    test_folder::allow_names_windows_cannot_have();
    let slug = "domains/sample";
    let timeline: Vec<Value> = serde_json::from_str(
        r#"[
            { "day": 0, "body": "covers alpha", "children": ["capabilities/alpha"] },
            { "day": 10, "body": "covers alpha", "children": ["capabilities/alpha", "capabilities/beta"] }
        ]"#,
    )
    .unwrap();
    let root = replayed("summary-freshness-unnameable", slug, "domain", &timeline);
    let vault = root.join("odd\nname");
    std::fs::create_dir_all(vault.join("domains")).unwrap();
    std::fs::write(
        vault.join(format!("{slug}.md")),
        note(slug, "domain", "covers alpha", &["capabilities/alpha"]),
    )
    .unwrap();
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    let answer = summary_freshness(
        vault.to_string_lossy().to_string(),
        vec![slug.to_string()],
        1,
    );
    assert_eq!(answer, Ok(SummaryFreshnessAnswer::default()));
}

#[test]
fn a_request_older_than_the_newest_for_its_folder_is_cancelled_and_a_newer_one_supersedes() {
    let newest = NewestRequests::default();
    let vault = Path::new("/vault");
    assert!(newest.begin(vault, 2));
    assert!(
        newest.begin(Path::new("/other"), 1),
        "each folder counts its own"
    );
    assert!(
        !newest.begin(vault, 1),
        "an older request never starts reading"
    );
    assert!(newest.is_newest(vault, 2));
    assert!(newest.begin(vault, 3));
    assert!(
        !newest.is_newest(vault, 2),
        "the read of 2 stops before its next note"
    );

    let root = TestFolder::canonical("summary-freshness-older-request");
    let _scope = EnforcedScope::granting(std::slice::from_ref(&root));
    let ask = |request| summary_freshness(root.to_string_lossy().to_string(), Vec::new(), request);
    assert!(ask(5).is_ok());
    assert_eq!(ask(4), Err("cancelled".to_string()));
}

/// A read a newer request replaced stops before its next note and answers `cancelled`, and what
/// it read is not kept: the next request reads every note. The newer request is a step budget,
/// not a second thread.
#[test]
fn a_superseded_read_stops_between_notes_answers_cancelled_and_keeps_nothing() {
    let timeline: Vec<Value> = serde_json::from_str(
        r#"[
            { "day": 0, "body": "covers alpha", "children": ["capabilities/alpha"] },
            { "day": 10, "body": "covers alpha", "children": ["capabilities/alpha", "capabilities/beta"] }
        ]"#,
    )
    .unwrap();
    let root = replayed(
        "summary-freshness-superseded",
        "domains/a",
        "domain",
        &timeline,
    );
    for slug in ["domains/b", "domains/c"] {
        std::fs::write(
            root.join(format!("{slug}.md")),
            note(slug, "domain", "covers alpha", &["capabilities/alpha"]),
        )
        .unwrap();
        git(&root, 20, &["add", "--", &format!("{slug}.md")]);
        git(&root, 20, &["commit", "-q", "-m", slug]);
    }
    let slugs: Vec<String> = ["domains/a", "domains/b", "domains/c"]
        .map(String::from)
        .to_vec();
    let asked = Cell::new(0);
    let replaced_after_one_note = || {
        asked.set(asked.get() + 1);
        asked.get() > 1
    };
    assert_eq!(
        judge(&GrantedVault::at(&root), &slugs, &replaced_after_one_note),
        Err("cancelled".to_string())
    );
    assert_eq!(
        asked.get(),
        3,
        "before the first note, before the second, and after the read"
    );

    let answer = judge(&GrantedVault::at(&root), &slugs, &|| false).unwrap();
    assert!(answer.unavailable.is_empty(), "{answer:?}");
    assert_eq!(answer.verdicts.len(), 1);
}

#[test]
fn a_lag_reads_in_whole_days_rounded_half_up_and_never_zero() {
    let day = DAY_S * 1000;
    assert_eq!(days_behind(1), 1);
    assert_eq!(days_behind(day / 2 - 1), 1);
    assert_eq!(days_behind(day + day / 2 - 1), 1);
    assert_eq!(days_behind(day + day / 2), 2);
    assert_eq!(days_behind(14 * day), 14);
}

#[test]
fn an_ungranted_folder_is_refused() {
    let vault = TestFolder::canonical("summary-freshness-vault");
    let elsewhere = TestFolder::canonical("summary-freshness-elsewhere");
    let _scope = EnforcedScope::granting(std::slice::from_ref(&vault));
    let refused = summary_freshness(
        elsewhere.to_string_lossy().to_string(),
        vec!["domains/shop".into()],
        1,
    )
    .unwrap_err();
    assert!(refused.contains("vault-root-not-granted"), "{refused}");
}

#[test]
fn only_note_names_up_to_the_cap_are_asked_about_each_once() {
    let mut slugs: Vec<String> = [
        "../outside",
        "/root",
        "a\\b",
        "",
        "domains/shop",
        "domains/shop",
    ]
    .map(String::from)
    .to_vec();
    slugs.extend((0..MAX_FRESHNESS_SLUGS).map(|n| format!("node-{n:03}")));
    let asked = requested_slugs(&slugs);
    assert_eq!(asked.first(), Some(&"domains/shop"));
    assert_eq!(asked.len(), MAX_FRESHNESS_SLUGS - 5);
}
