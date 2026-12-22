#![allow(
    clippy::disallowed_methods,
    reason = "the test reads the committed fixture folder"
)]

use super::*;

fn text(name: &str, text: &str) -> Candidate {
    Candidate {
        name: name.to_string(),
        text: CandidateText::Text(text.to_string()),
    }
}

fn record(date: &str, extra: &str, body: &str) -> String {
    format!("---\ntitle: R\ndoc_type: experiment\ndate: {date}\n{extra}---\n\n{body}\n")
}

fn fixture_folder() -> Vec<Candidate> {
    let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../tests/fixtures/experiment-records");
    let mut candidates: Vec<Candidate> = std::fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap())
        .filter_map(|entry| {
            let name = entry.file_name().into_string().unwrap();
            is_candidate_name(&name)
                .then(|| text(&name, &std::fs::read_to_string(entry.path()).unwrap()))
        })
        .collect();
    candidates.sort_by(|a, b| b.name.cmp(&a.name));
    candidates
}

fn by_file<'a>(records: &'a ExperimentRecords, file: &str) -> &'a ExperimentRecord {
    records
        .records
        .iter()
        .find(|record| record.file == file)
        .unwrap_or_else(|| panic!("{file} is a record"))
}

#[test]
fn the_fixture_folder_reads_as_the_contract_says() {
    let answer = project_records(fixture_folder(), 0);
    let files: Vec<&str> = answer.records.iter().map(|r| r.file.as_str()).collect();
    assert_eq!(
        files,
        [
            "2026-01-05-every-optional-key.md",
            "2026-01-04-한글-기록.md",
            "2026-01-03-unknown-key.md",
            "2026-01-02-schema-one.md",
            "2026-01-01-unknown-verdict.md",
            "2025-12-31-non-scalar-metric.md",
        ]
    );
    let not_read: Vec<(&str, NotReadReason, Option<&str>)> = answer
        .not_read
        .iter()
        .map(|n| (n.file.as_str(), n.reason, n.value.as_deref()))
        .collect();
    assert_eq!(
        not_read,
        [
            ("no-date-anywhere.md", NotReadReason::NoDate, None),
            (
                "2025-12-27-info-block-does-not-parse.md",
                NotReadReason::Unparsed,
                None
            ),
            (
                "2025-12-26-a-newer-format.md",
                NotReadReason::NewerFormat,
                Some("2")
            ),
        ]
    );
    let serialized = serde_json::to_string(&answer).unwrap();
    for absent in [
        "an-index",
        "no-info-block",
        "README",
        "plain-note",
        "PLANTED",
    ] {
        assert!(!serialized.contains(absent), "{absent} reached the answer");
    }

    assert_eq!(
        by_file(&answer, "2026-01-01-unknown-verdict.md").verdict,
        Verdict::Unknown {
            value: "promising".into()
        }
    );
    let marked: Vec<(&str, &str)> = answer
        .records
        .iter()
        .flat_map(|r| r.metrics.iter().map(move |m| (r.file.as_str(), m)))
        .filter(|(_, m)| !m.number)
        .map(|(file, m)| (file, m.name.as_str()))
        .collect();
    assert_eq!(marked, [("2025-12-31-non-scalar-metric.md", "samples")]);

    let every = by_file(&answer, "2026-01-05-every-optional-key.md");
    assert_eq!(every.verdict, Verdict::Adopted);
    assert_eq!(every.subjects, ["code-reviewer", "implementer"]);
    // Numbers as written: the trailing zero stays.
    assert_eq!(every.metrics[2].written, "18.80");
    assert_eq!(every.links.len(), 3);
    let hangul = by_file(&answer, "2026-01-04-한글-기록.md");
    assert_eq!(hangul.title, "한글 이름의 실험 기록");
    assert_eq!(hangul.subjects, ["코드 리뷰어"]);
    assert_eq!(hangul.metrics[0].name, "걸린_분");
}

#[expect(
    clippy::many_single_char_names,
    reason = "the names follow the notation of the formula the code computes"
)]
#[test]
fn follow_up_marks_only_the_record_holding_the_line() {
    let a = record(
        "2026-02-01",
        "",
        "Body.\n\nFollow-up (2026-02-03): rescored [B](2026-02-02-b.md).",
    );
    let b = record("2026-02-02", "", "B says nothing of A.");
    let c = record("2026-02-03", "", "C.");
    let d = record(
        "2026-02-04",
        "links:\n  - docs/experiments/2026-02-03-c.md\n",
        "D.",
    );
    let e = record(
        "2026-02-05",
        "",
        "Follow-up (2026-02-06): see [gone](2026-01-01-gone.md).",
    );
    let answer = project_records(
        vec![
            text("2026-02-01-a.md", &a),
            text("2026-02-02-b.md", &b),
            text("2026-02-03-c.md", &c),
            text("2026-02-04-d.md", &d),
            text("2026-02-05-e.md", &e),
        ],
        0,
    );
    let marked: Vec<&str> = answer
        .records
        .iter()
        .filter(|r| r.followed_up.is_some())
        .map(|r| r.file.as_str())
        .collect();
    assert_eq!(marked, ["2026-02-05-e.md", "2026-02-01-a.md"]);
    assert_eq!(
        by_file(&answer, "2026-02-01-a.md").followed_up.as_deref(),
        Some("2026-02-03")
    );
    let b = by_file(&answer, "2026-02-02-b.md");
    assert!(b.followed_up.is_none() && b.cites.is_empty() && b.cited_by.is_empty());
    assert_eq!(
        by_file(&answer, "2026-02-03-c.md").cited_by,
        ["2026-02-04-d.md"]
    );
    assert_eq!(
        by_file(&answer, "2026-02-04-d.md").cites,
        ["2026-02-03-c.md"]
    );
    // A Follow-up line is not a citation either way.
    assert!(by_file(&answer, "2026-02-01-a.md").cites.is_empty());

    let quoted = record_text("2026-02-01-a.md", a.clone(), a.len() as u64).unwrap();
    assert_eq!(
        quoted.follow_ups,
        [FollowUp {
            date: "2026-02-03".into(),
            line: "Follow-up (2026-02-03): rescored [B](2026-02-02-b.md).".into(),
            target: Some("2026-02-02-b.md".into()),
        }]
    );
    let missing = record_text("2026-02-05-e.md", e, 0).unwrap();
    assert_eq!(
        missing.follow_ups[0].target.as_deref(),
        Some("2026-01-01-gone.md")
    );
}

#[test]
fn mutual_follow_ups_each_mark_their_own_record() {
    let a = record(
        "2026-03-01",
        "",
        "Follow-up (2026-03-02): [b](2026-03-02-b.md).",
    );
    let b = record(
        "2026-03-02",
        "",
        "Follow-up (2026-03-01): [a](2026-03-01-a.md).",
    );
    let answer = project_records(
        vec![text("2026-03-01-a.md", &a), text("2026-03-02-b.md", &b)],
        0,
    );
    assert!(answer.records.iter().all(|r| r.followed_up.is_some()));
}

#[test]
fn the_list_carries_no_record_text() {
    let answer_for = |filler: usize| {
        let candidates: Vec<Candidate> = (0..1_000)
            .map(|index| {
                let body = format!("BODY-{index} {}", "word ".repeat(filler));
                text(
                    &format!("2026-04-01-r{index:04}.md"),
                    &record("2026-04-01", "verdict: adopted\n", &body),
                )
            })
            .collect();
        serde_json::to_string(&project_records(candidates, 0)).unwrap()
    };
    let short = answer_for(1);
    let long = answer_for(2_000);
    assert_eq!(short.len(), long.len());
    assert!(!short.contains("BODY-"));
}

#[test]
fn an_undeclared_file_gives_no_text_on_selection() {
    let plain = "---\ntitle: plain\ndate: 2026-01-01\n---\nSECRET-ISH\n".to_string();
    assert!(record_text("2026-01-01-plain.md", plain, 0).is_none());
    let broken = "---\ndoc_type: experiment\nno colon here\n---\nX\n".to_string();
    assert!(record_text("2026-01-01-broken.md", broken, 0).is_none());
}

#[test]
fn a_too_large_file_is_named_only_when_its_head_declares_it() {
    let declared = Candidate {
        name: "2026-01-01-big.md".into(),
        text: CandidateText::TooLarge {
            head: "---\ndoc_type: experiment\ndate: 2026-01-01\n".into(),
        },
    };
    let undeclared = Candidate {
        name: "2026-01-01-big-note.md".into(),
        text: CandidateText::TooLarge {
            head: "---\ntitle: x\n".into(),
        },
    };
    let answer = project_records(vec![declared, undeclared], 0);
    assert!(answer.records.is_empty());
    assert_eq!(answer.not_read.len(), 1);
    assert_eq!(answer.not_read[0].file, "2026-01-01-big.md");
    assert_eq!(answer.not_read[0].reason, NotReadReason::TooLarge);
}

#[test]
fn a_record_takes_its_date_and_title_from_the_fallbacks() {
    let text_of = "---\ndoc_type: \"experiment\"\n---\n\n# From the heading\n";
    let answer = project_records(vec![text("2026-05-06-fallbacks.md", text_of)], 0);
    let only = &answer.records[0];
    assert_eq!(only.date, "2026-05-06");
    assert_eq!(only.title, "From the heading");
    assert_eq!(only.verdict, Verdict::None);
    let unnamed = project_records(
        vec![text("2026-05-07-x.md", "---\ndoc_type: experiment\n---\n")],
        0,
    );
    assert_eq!(unnamed.records[0].title, "2026-05-07-x.md");
}

#[test]
fn same_dates_order_by_file_name_descending() {
    let answer = project_records(
        vec![
            text("2026-06-01-a.md", &record("2026-06-01", "", "")),
            text("2026-06-01-c.md", &record("2026-06-01", "", "")),
            text("2026-06-02-b.md", &record("2026-06-02", "", "")),
        ],
        0,
    );
    let files: Vec<&str> = answer.records.iter().map(|r| r.file.as_str()).collect();
    assert_eq!(
        files,
        ["2026-06-02-b.md", "2026-06-01-c.md", "2026-06-01-a.md"]
    );
}

#[test]
fn only_markdown_files_other_than_the_readme_are_candidates() {
    for name in ["2026-01-01-x.md", "한글.md"] {
        assert!(is_candidate_name(name), "{name}");
    }
    for name in [
        "README.md",
        "readme.md",
        ".hidden.md",
        "x.txt",
        ".md",
        "secrets.md",
        "a/b.md",
    ] {
        assert!(!is_candidate_name(name), "{name}");
    }
}

/// A record at the size cap holding tens of thousands of distinct links reads them all.
#[test]
fn a_long_distinct_list_reads_whole() {
    let mut links = String::new();
    let mut count = 0;
    while (links.len() as u64) < RECORD_MAX_BYTES - 2_048 {
        links.push_str(&format!("  - l{count}\n"));
        count += 1;
    }
    assert!(
        count > 24_000,
        "the list is as long as the cap allows: {count}"
    );
    let file = record("2026-01-01", &format!("links:\n{links}"), "Body.");
    assert!(file.len() as u64 <= RECORD_MAX_BYTES);
    let answer = project_records([text("2026-01-01-long.md", &file)], 0);
    assert_eq!(answer.records[0].links.len(), count);
}

/// Every Harness reading lists up to 2,000 records, opened or not, so removing duplicates stays
/// linear. At 400,000 distinct items a linear pass takes well under a second on any runner; the
/// quadratic one it replaced makes about 8e10 comparisons, minutes even optimized, so the bound
/// separates them without depending on a runner's speed.
#[test]
fn removing_duplicates_stays_linear() {
    let items: Vec<String> = (0..400_000).map(|n| format!("l{n}")).collect();
    let started = std::time::Instant::now();
    let kept = record::keep_distinct(items);
    let took = started.elapsed();
    assert_eq!(kept.len(), 400_000);
    assert!(took.as_secs() < 20, "400,000 items took {took:?}");
    assert_eq!(
        record::keep_distinct(vec![" a ".into(), "a".into(), String::new(), "b".into()]),
        vec!["a".to_string(), "b".to_string()]
    );
}
