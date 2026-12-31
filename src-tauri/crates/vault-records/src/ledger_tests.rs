use serde_json::{Value, json};

use super::{LINES_TOLD, RoundsLedger};
use crate::log::Pass;

fn read(ledger: &str) -> Value {
    match RoundsLedger::last(ledger.as_bytes(), LINES_TOLD, || false).expect("reads") {
        Pass::ToTheEnd(ledger) => serde_json::to_value(ledger).expect("writes"),
        Pass::OutOfTime => panic!("the time was never up"),
    }
}

fn pass(change: &Value) -> Value {
    let mut line = json!({
        "v": 1, "id": "p1", "roundId": "r1", "roundName": "Pages still match", "kind": "consistency",
        "startedAt": "2026-09-17T01:00:00.000Z", "endedAt": "2026-09-17T01:00:04.000Z",
        "outcome": "held", "checked": 14, "stale": [], "written": [], "refused": [], "called": [],
        "agentTurns": 0, "summary": "", "trigger": "clock",
    });
    for (name, value) in change.as_object().expect("fields") {
        line[name] = value.clone();
    }
    line
}

/// The one pass of a ledger that holds `line` alone.
fn told(line: &Value) -> Value {
    let ledger = read(&format!("{line}\n"));
    assert_eq!(ledger["damaged"], 0, "{line}");
    ledger["passes"][0].clone()
}

#[test]
fn newer_and_damaged_lines_are_counted_and_the_rest_is_told_in_order() {
    let ledger = [
        pass(&json!({ "id": "a" })).to_string(),
        "{ broken".into(),
        json!({ "v": 2, "run": "a later shape" }).to_string(),
        json!({ "v": 2.0 }).to_string(),
        pass(&json!({ "outcome": "exploded" })).to_string(),
        pass(&json!({ "startedAt": "last night" })).to_string(),
        json!([1, "p1"]).to_string(),
        String::new(),
        pass(&json!({ "id": "b" })).to_string(),
    ]
    .join("\n");
    let told = read(&ledger);
    let ids: Vec<_> = told["passes"]
        .as_array()
        .expect("a list")
        .iter()
        .map(|pass| pass["id"].as_str().expect("an id"))
        .collect();
    assert_eq!(ids, ["a", "b"]);
    assert_eq!((&told["newer"], &told["damaged"]), (&json!(2), &json!(4)));
}

#[test]
fn a_recheck_told_of_twice_is_one_run_as_its_later_line_has_it() {
    let recheck = |id: &str, turns: u8, slugs: &[&str]| {
        let concepts: Vec<_> = slugs
            .iter()
            .map(|slug| json!({ "slug": slug, "path": format!("{slug}.md"), "outcome": "accurate", "files": [] }))
            .collect();
        pass(&json!({ "id": id, "kind": "recheck", "agentTurns": turns, "recheck": { "concepts": concepts } })).to_string()
    };
    let ledger = [
        recheck("a", 1, &["pay"]),
        recheck("b", 1, &["ship"]),
        recheck("a", 2, &["pay", "refund"]),
    ]
    .join("\n");
    let told = read(&ledger);
    let passes = told["passes"].as_array().expect("a list");
    let ids: Vec<_> = passes.iter().map(|pass| &pass["id"]).collect();
    assert_eq!(ids, ["b", "a"]);
    assert_eq!(passes[1]["agentTurns"], 2);
    let concepts = passes[1]["recheck"]["concepts"].as_array();
    assert_eq!(concepts.expect("concepts").len(), 2);
}

#[test]
fn a_gap_belongs_to_no_schedule_and_a_line_that_did_not_say_more_says_none() {
    let gap = json!({
        "v": 1, "id": "gap", "startedAt": "2026-09-17T01:12:00.000Z",
        "endedAt": "2026-09-17T08:55:00.000Z", "outcome": "asleep", "agentTurns": 0,
    });
    assert_eq!(
        told(&gap),
        json!({
            "id": "gap", "roundId": null, "roundName": null, "kind": null,
            "startedAt": "2026-09-17T01:12:00.000Z", "endedAt": "2026-09-17T08:55:00.000Z",
            "outcome": "asleep", "checked": 0, "stale": [], "changedSources": null, "written": [],
            "refused": [], "called": [], "places": null, "agentTurns": 0, "summary": "",
            "trigger": "clock", "note": null, "undone": null, "leftAsIs": null, "recheck": null,
        })
    );
}

/// A word of an older or a newer build costs its own field, and an item its own place in the list.
#[test]
fn what_a_line_says_that_this_build_does_not_know_is_left_out() {
    let line = pass(&json!({
        "kind": "recheck", "outcome": "rechecked", "note": "sunspots", "trigger": "tide",
        "stale": ["wiki/refunds", 7],
        "changedSources": [{ "path": "sources/terms.md", "pages": ["wiki/refunds"] }, { "pages": [] }],
        "leftAsIs": ["wiki/notes.md", 3],
        "undone": [
            { "path": "wiki/plan.md", "reason": "duplicate-key", "key": "status", "action": "restored", "copy": "kept.md" },
            { "path": "wiki/x.md", "reason": "sunspots", "action": "restored" },
            "wiki/y.md",
        ],
        "recheck": {
            "head": "a", "sentBytes": 2048, "waiting": -3, "hold": { "reason": "weather" }, "error": "sunspots",
            "rewritten": ["wiki/plan.md", 4], "diskDiffers": ["capabilities/ship.md"],
            "concepts": [
                { "slug": "capabilities/keys", "path": "capabilities/keys.md", "outcome": "left", "leftReason": "refused-path", "leftPath": ".env.local" },
                { "slug": "x", "path": "x.md", "outcome": "perfect" },
            ],
        },
    }));
    let told = told(&line);
    assert_eq!(
        (&told["note"], &told["trigger"]),
        (&json!(null), &json!("clock"))
    );
    assert_eq!(told["stale"], json!(["wiki/refunds"]));
    assert_eq!(
        told["changedSources"],
        json!([{ "path": "sources/terms.md", "pages": ["wiki/refunds"] }])
    );
    assert_eq!(told["leftAsIs"], json!(["wiki/notes.md"]));
    assert_eq!(
        told["undone"],
        json!([{ "path": "wiki/plan.md", "reason": "duplicate-key", "key": "status", "action": "restored", "copy": "kept.md" }])
    );
    assert_eq!(
        told["recheck"],
        json!({
            "head": "a", "commit": null, "sentBytes": 2048, "waiting": 0, "skippedUncommitted": 0,
            "ignored": 0, "hold": null, "error": null, "detail": null, "restored": null, "copy": null,
            "undoOf": null, "undone": null, "rewritten": ["wiki/plan.md"],
            "diskDiffers": ["capabilities/ship.md"],
            "concepts": [{
                "slug": "capabilities/keys", "path": "capabilities/keys.md", "outcome": "left",
                "files": [], "reason": null, "passage": null, "leftReason": "refused-path",
                "leftPath": ".env.local", "basis": null, "source": null, "comparedFrom": null, "edits": null,
            }],
        })
    );
}

#[test]
fn a_correction_that_cannot_be_read_is_dropped_and_an_unknown_check_is_unchecked() {
    let line = pass(&json!({
        "kind": "recheck", "outcome": "rechecked",
        "recheck": {
            "hold": { "reason": "aside", "detail": "atlas-2" },
            "concepts": [{
                "slug": "pay", "path": "pay.md", "outcome": "outdated",
                "edits": [
                    { "passage": "Pays once.", "replacement": "", "check": "doubted", "doubt": "It retries." },
                    { "passage": "Pays twice." },
                    "Pays",
                    { "passage": "Fast.", "replacement": "Slow.", "check": "sunspots" },
                    { "passage": "A", "replacement": "B", "check": "holds" },
                ],
            }],
        },
    }));
    let told = &told(&line)["recheck"];
    assert_eq!(told["hold"]["reason"], "aside");
    assert_eq!(
        told["concepts"][0]["edits"],
        json!([
            { "passage": "Pays once.", "replacement": "", "check": "doubted", "doubt": "It retries." },
            { "passage": "Fast.", "replacement": "Slow.", "check": "unchecked", "doubt": null },
            { "passage": "A", "replacement": "B", "check": "holds", "doubt": null },
        ])
    );
}

#[test]
fn the_summary_older_builds_wrote_for_an_ontology_review_that_had_none_is_none() {
    let filler = "Read-only refinement review completed.";
    for (kind, summary, told_as) in [
        ("ontology", filler, ""),
        ("ontology", "One binding gap", "One binding gap"),
        ("service", filler, filler),
    ] {
        let line = pass(&json!({ "kind": kind, "summary": summary }));
        assert_eq!(told(&line)["summary"], told_as, "{kind}: {summary}");
    }
}

#[test]
fn a_map_check_that_counts_has_its_counts_and_one_without_them_is_damaged() {
    let check = |change: Value| {
        let mut line = pass(
            &json!({ "kind": "mapCheck", "outcome": "checked", "end": "checked", "counts": { "concepts": 87, "foundConcepts": null, "tooMany": true, "isFirst": true } }),
        );
        for (name, value) in change.as_object().expect("fields") {
            line[name] = value.clone();
        }
        read(&line.to_string())
    };
    let counted = check(json!({}));
    assert_eq!(counted["passes"], json!([]));
    let counts = &counted["mapChecks"][0]["counts"];
    assert_eq!(
        (
            &counts["concepts"],
            &counts["foundConcepts"],
            &counts["changedConcepts"],
            &counts["newConcepts"],
            &counts["isFirst"]
        ),
        (
            &json!(87),
            &json!(null),
            &json!(null),
            &json!(0),
            &json!(true)
        )
    );
    for (written, read) in [
        (json!(71), json!(71)),
        (json!("71"), json!(null)),
        (json!(-1), json!(null)),
    ] {
        let line = check(json!({ "counts": { "changedConcepts": written } }));
        assert_eq!(line["mapChecks"][0]["counts"]["changedConcepts"], read);
    }
    let failed = check(json!({ "end": "failedGit", "detail": "fatal: bad object" }));
    assert_eq!(failed["mapChecks"][0]["end"], "failed-git");
    assert_eq!(failed["mapChecks"][0]["counts"], json!(null));
    for broken in [
        json!({ "counts": "all" }),
        json!({ "end": "perfect" }),
        json!({ "roundId": null }),
    ] {
        assert_eq!(check(broken.clone())["damaged"], 1, "{broken}");
    }
}

#[test]
fn a_ledger_longer_than_the_writer_keeps_is_told_from_its_end_and_a_heavy_one_is_refused() {
    let line = |id: usize, name: &str| {
        pass(&json!({ "id": id.to_string(), "roundName": name })).to_string() + "\n"
    };
    let long: String = (0..LINES_TOLD + 5).map(|id| line(id, "")).collect();
    let told = read(&long);
    let passes = told["passes"].as_array().expect("a list");
    assert_eq!(passes.len(), LINES_TOLD);
    assert_eq!(passes[0]["id"], "5");

    let heavy: String = (0..20).map(|id| line(id, &"a".repeat(900_000))).collect();
    let refused = RoundsLedger::last(heavy.as_bytes(), LINES_TOLD, || false);
    assert!(refused.is_err(), "an answer of 18 MB crossed");
}

#[test]
fn a_ledger_not_read_to_its_end_in_time_gives_no_count() {
    let pass = RoundsLedger::last(&b"broken\n"[..], LINES_TOLD, || true).expect("reads");
    assert_eq!(pass, Pass::OutOfTime);
}

#[test]
fn a_run_whose_answer_the_page_cut_inside_an_emoji_stays_in_the_history() {
    let line = pass(&json!({ "summary": "CUT" }))
        .to_string()
        .replace("CUT", r"done \ud83d");
    let ledger = read(&line);
    assert_eq!(ledger["damaged"], 0);
    assert_eq!(ledger["passes"][0]["summary"], "done \u{fffd}");
}
