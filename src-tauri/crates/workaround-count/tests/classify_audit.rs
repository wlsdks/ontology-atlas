//! Criterion 2 of `docs/specs/2026-12-19-weeds-lens.md`: the classifier against calls people
//! labelled by hand.
//!
//! - `timer-audit-2026-12-19.json`: the 349 raw timer calls of the 2026-12-19 audit. A call is a
//!   workaround when the audit put it in P1-P5; L1-L3 are legitimate; U (unsure) is left out.
//!   Precision at least 0.90 and recall at least 0.80, every disagreement printed.
//! - `timer-audit-2026-12-19.helpers.json`: the 160 calls of the shared timing helpers that the
//!   later cleanup put in place of raw timers, labelled by the 2026-12-20 disguise audit. A helper
//!   call is read by its callback like a raw call; its numbers are printed, and the raw and helper
//!   calls together hold the same bar.
//! - `timer-audit-2026-12-19.syntax.json`: every `.catch` handler, empty `catch` and
//!   `eslint-disable` hit at the audit's commit, with the shape the definition gives each; the
//!   classifier agrees on every one.
//!
//! The fixtures are data generated once from the audits; a classifier change that moves a number
//! below its bar fails here, and the printed disagreements say which calls moved.

use std::collections::{BTreeMap, HashMap};

use serde::Deserialize;
use workaround_count::classify::{Deferral, Verdict, classify_file, deferrals};

const RAW: &str = include_str!("fixtures/timer-audit-2026-12-19.json");
const HELPERS: &str = include_str!("fixtures/timer-audit-2026-12-19.helpers.json");
const SYNTAX: &str = include_str!("fixtures/timer-audit-2026-12-19.syntax.json");

const PRECISION: f64 = 0.90;
const NOT_FOUND: &str = "not found as a deferral";
const RECALL: f64 = 0.80;

#[derive(Deserialize)]
struct TimerFixture {
    commit: String,
    calls: Vec<Call>,
    files: BTreeMap<String, String>,
}

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Call {
    file: String,
    line: u32,
    call: String,
    audit: String,
    reason: String,
    #[serde(default)]
    judged_from: Option<String>,
    /// Why a call the audit listed is not one this classifier reads.
    #[serde(default)]
    out_of_scope: Option<String>,
}

#[derive(Deserialize)]
struct SyntaxFixture {
    hits: Vec<Hit>,
    files: BTreeMap<String, String>,
}

#[derive(Deserialize)]
struct Hit {
    file: String,
    line: u32,
    text: String,
    expected: Option<String>,
}

/// The shape each patch class of the audit names.
fn audit_shape(class: &str) -> Option<&'static str> {
    match class {
        "P1" => Some("stateLater"),
        "P2" => Some("waitLayout"),
        "P3" => Some("focusLater"),
        "P4" => Some("waitStore"),
        "P5" => Some("retryFrames"),
        _ => None,
    }
}

/// One labelled call and what the classifier made of it.
struct Judged {
    call: Call,
    /// The audit says it defers a root cause.
    labelled: bool,
    /// The classifier's shape, when it counts the call.
    counted: Option<String>,
    why: String,
}

fn judge(fixture: &TimerFixture) -> Vec<Judged> {
    let mut by_file: HashMap<&str, Vec<Deferral>> = HashMap::new();
    for (file, text) in &fixture.files {
        by_file.insert(file, deferrals(file, text));
    }
    let mut out = Vec::new();
    for call in &fixture.calls {
        if call.audit == "U" || call.out_of_scope.is_some() {
            continue;
        }
        let found = by_file.get_mut(call.file.as_str()).and_then(|found| {
            let index = found
                .iter()
                .position(|d| d.line == call.line && d.callee == call.call)
                .or_else(|| found.iter().position(|d| d.line == call.line))?;
            Some(found.remove(index))
        });
        let (counted, why) = match found {
            Some(Deferral {
                verdict: Verdict::Counted { shape, at },
                ..
            }) => (Some(shape), format!("counted at {at:?}")),
            Some(Deferral {
                verdict: Verdict::Legitimate(reason),
                ..
            }) => (None, format!("{reason:?}")),
            None => (None, NOT_FOUND.to_string()),
        };
        out.push(Judged {
            labelled: call.audit.starts_with('P'),
            call: call.clone(),
            counted,
            why,
        });
    }
    out
}

struct Score {
    precision: f64,
    recall: f64,
    true_positive: usize,
    counted: usize,
    labelled: usize,
}

fn score(judged: &[&Judged]) -> Score {
    let true_positive = judged
        .iter()
        .filter(|j| j.labelled && j.counted.is_some())
        .count();
    let counted = judged.iter().filter(|j| j.counted.is_some()).count();
    let labelled = judged.iter().filter(|j| j.labelled).count();
    Score {
        precision: ratio(true_positive, counted),
        recall: ratio(true_positive, labelled),
        true_positive,
        counted,
        labelled,
    }
}

fn ratio(part: usize, whole: usize) -> f64 {
    if whole == 0 {
        1.0
    } else {
        let count = |of: usize| f64::from(u32::try_from(of).expect("a count of findings"));
        count(part) / count(whole)
    }
}

fn report(name: &str, judged: &[Judged]) -> Score {
    let all: Vec<&Judged> = judged.iter().collect();
    let total = score(&all);
    println!(
        "{name}: {} calls scored; precision {:.3} ({}/{}), recall {:.3} ({}/{})",
        judged.len(),
        total.precision,
        total.true_positive,
        total.counted,
        total.recall,
        total.true_positive,
        total.labelled
    );
    for shape in [
        "focusLater",
        "stateLater",
        "waitLayout",
        "waitStore",
        "retryFrames",
    ] {
        let class = ["P1", "P2", "P3", "P4", "P5"]
            .into_iter()
            .find(|class| audit_shape(class) == Some(shape))
            .unwrap_or("");
        let said = judged
            .iter()
            .filter(|j| j.counted.as_deref() == Some(shape))
            .count();
        let labelled = judged.iter().filter(|j| j.call.audit == class).count();
        let both = judged
            .iter()
            .filter(|j| j.counted.as_deref() == Some(shape) && j.call.audit == class)
            .count();
        let workaround = judged
            .iter()
            .filter(|j| j.counted.as_deref() == Some(shape) && j.labelled)
            .count();
        println!(
            "  {shape:<12} vs {class}: counted {said}, of them {class} {both} and any patch {workaround}; {class} labelled {labelled}, counted as {shape} {both} (precision {:.2} as a patch, recall {:.2})",
            ratio(workaround, said),
            ratio(both, labelled)
        );
    }
    let disagreements: Vec<&Judged> = judged
        .iter()
        .filter(|j| j.labelled != j.counted.is_some())
        .collect();
    println!("  {} disagreements:", disagreements.len());
    for j in disagreements {
        println!(
            "    {}:{} {} audit {} ({}){} -> {}: {}",
            j.call.file,
            j.call.line,
            j.call.call,
            j.call.audit,
            j.call.reason,
            j.call
                .judged_from
                .as_deref()
                .map_or_default(|from| format!(", judged from {from}")),
            j.counted.as_deref().unwrap_or("not counted"),
            j.why
        );
    }
    total
}

/// A labelled call the classifier does not see as a deferral is a reader or fixture fault, never a
/// disagreement about meaning.
fn assert_every_call_found(judged: &[Judged]) {
    let missing: Vec<String> = judged
        .iter()
        .filter(|j| j.why == NOT_FOUND)
        .map(|j| format!("{}:{} {}", j.call.file, j.call.line, j.call.call))
        .collect();
    assert!(
        missing.is_empty(),
        "labelled calls not read as deferrals: {missing:?}"
    );
}

fn fixture(json: &str) -> TimerFixture {
    serde_json::from_str(json).expect("fixture parses")
}

#[test]
fn classify_raw_timer_calls_agree_with_the_audit() {
    let raw = fixture(RAW);
    assert_eq!(
        raw.calls.len(),
        349,
        "the audit labelled 349 calls at {}",
        raw.commit
    );
    let judged = judge(&raw);
    let total = report("raw timer calls (2026-12-19 audit)", &judged);
    assert_every_call_found(&judged);
    assert!(
        total.precision >= PRECISION && total.recall >= RECALL,
        "precision {:.3} (bar {PRECISION}), recall {:.3} (bar {RECALL}); disagreements above",
        total.precision,
        total.recall
    );
}

#[test]
fn classify_shared_helper_calls_by_their_callbacks() {
    let helpers = fixture(HELPERS);
    assert_eq!(
        helpers.calls.len(),
        160,
        "the disguise audit labelled 160 calls"
    );
    let judged = judge(&helpers);
    report("shared helper calls (2026-12-20 disguise audit)", &judged);
    assert_every_call_found(&judged);
    // Which helper calls the classifier reads, and why the rest are left alone.
    let mut read: BTreeMap<(String, String), usize> = BTreeMap::new();
    for j in &judged {
        let why = j.counted.clone().unwrap_or_else(|| j.why.clone());
        *read.entry((j.call.call.clone(), why)).or_default() += 1;
    }
    for ((callee, why), count) in &read {
        println!("  {callee:<16} {why:<16} {count}");
    }
    let mut both = judge(&fixture(RAW));
    both.extend(judged);
    let all: Vec<&Judged> = both.iter().collect();
    let total = score(&all);
    println!(
        "raw and helper calls together: precision {:.3}, recall {:.3}",
        total.precision, total.recall
    );
    assert!(
        total.precision >= PRECISION && total.recall >= RECALL,
        "raw and helper calls together: precision {:.3}, recall {:.3}",
        total.precision,
        total.recall
    );
}

#[test]
fn classify_catches_and_disables_by_the_definition() {
    let syntax: SyntaxFixture = serde_json::from_str(SYNTAX).expect("fixture parses");
    let mut found: HashMap<(&str, u32), String> = HashMap::new();
    for (file, text) in &syntax.files {
        for finding in classify_file(file, text) {
            found.insert((file.as_str(), finding.line), finding.shape);
        }
    }
    let mut disagreements = Vec::new();
    let mut agreed: BTreeMap<String, usize> = BTreeMap::new();
    for hit in &syntax.hits {
        let got = found.get(&(hit.file.as_str(), hit.line));
        let expected = hit.expected.as_ref();
        // A hit the definition leaves out may still share its line with a counted timer.
        let as_expected = match expected {
            Some(shape) => got == Some(shape),
            None => got.is_none_or(|shape| {
                !["swallowed", "emptyCatch", "lintOff"].contains(&shape.as_str())
            }),
        };
        if as_expected {
            *agreed
                .entry(expected.cloned().unwrap_or_else(|| "none".into()))
                .or_default() += 1;
        } else {
            disagreements.push(format!(
                "{}:{} `{}` expected {} got {}",
                hit.file,
                hit.line,
                hit.text,
                expected.map_or("none", String::as_str),
                got.map_or("none", String::as_str)
            ));
        }
    }
    println!("catches and disables: agreed {agreed:?}");
    for disagreement in &disagreements {
        println!("  {disagreement}");
    }
    assert!(
        disagreements.is_empty(),
        "{} disagreements above",
        disagreements.len()
    );
}

/// A handler that defers a focus counts once, where the deferral is written, not at every place
/// that names the handler: `src/views/change-briefing` holds exactly the audit's 37 P3 lines,
/// not the 50 counted when each `onClick={returnToChange}` counted again.
#[test]
fn classify_counts_a_handler_once_however_often_it_is_named() {
    let raw = fixture(RAW);
    let folder = "src/views/change-briefing/";
    let patches: Vec<(String, u32)> = raw
        .calls
        .iter()
        .filter(|call| call.file.starts_with(folder) && call.audit.starts_with('P'))
        .map(|call| (call.file.clone(), call.line))
        .collect();
    let timer_rows: Vec<String> = workaround_count::shapes()
        .iter()
        .filter(|row| row.family == workaround_count::ShapeFamily::Timer)
        .map(|row| row.id.clone())
        .collect();
    let mut found: Vec<(String, u32)> = raw
        .files
        .iter()
        .filter(|(file, _)| file.starts_with(folder))
        .flat_map(|(file, text)| classify_file(file, text))
        .filter(|finding| timer_rows.contains(&finding.shape))
        .map(|finding| (finding.file, finding.line))
        .collect();
    found.sort();
    let mut expected = patches;
    expected.sort();
    assert_eq!(expected.len(), 37, "the audit's P calls in {folder}");
    assert_eq!(found, expected);
}
