//! How much of what a person has to look at hangs from a work, folder by folder: the table the
//! list's order was decided on. A change of the rule changes these numbers, and is a decision.

#[path = "support/day.rs"]
mod day;

use std::collections::{BTreeSet, HashSet};
use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{
    DocumentType, OrganizationDocument, Overview, SourceText, judge_folder, overview, read_folder,
};

fn committed(name: &str, today: &str) -> Overview {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/fixtures")
        .join(name);
    overview(
        &read_folder(&VaultRoot::open(&path).expect("a fixture folder")),
        &day(today),
    )
}

/// A small online shop read by an agent: one process of six works and one work of its own. A line
/// is a document: its place, its claims as `says answer`, and `?` for each question it leaves open.
const SHOP: &str = "\
commitments/exchange-stock: promised_by roles/packing-lead; promised_to roles/operations-lead; due 2026-12-19; state promised
decisions/approve-refund: decided_by roles/owner; threshold over 50; threshold over 30
goals/first-reply: wanted_by roles/owner; changes work/answer-inquiries
roles/operations-lead: in units/shop
roles/owner: in units/shop
roles/packing-lead: in units/shop
systems/messenger:
systems/order-program: ?
units/shop:
work/answer-inquiries: done_by roles/operations-lead; uses systems/order-program; needs decisions/approve-refund; ?
work/check-refund: done_by roles/owner; part_of work/answer-inquiries; then work/send-reply
work/find-order: done_by roles/operations-lead; uses systems/order-program; part_of work/answer-inquiries; then work/write-reply
work/handle-damage: done_by roles/packing-lead; uses systems/messenger
work/send-reply: done_by roles/operations-lead; part_of work/answer-inquiries
work/sort: done_by roles/operations-lead; part_of work/answer-inquiries; then work/find-order
work/write-reply: done_by roles/operations-lead; part_of work/answer-inquiries; then work/check-refund";

fn shop() -> Overview {
    let read = SHOP
        .lines()
        .map(|line| {
            let (place, rest) = line.split_once(':').expect("a place and what it says");
            let (questions, claims): (Vec<&str>, Vec<&str>) = rest
                .split(';')
                .map(str::trim)
                .filter(|part| !part.is_empty())
                .partition(|part| *part == "?");
            let slug = format!("organization/{place}");
            let text = document_text(place, &claims, questions.len());
            let read = OrganizationDocument::read(text).map_err(|reason| reason.to_string());
            (slug, read)
        })
        .collect();
    let folder = judge_folder(
        read,
        |cited| {
            cited
                .into_iter()
                .map(|path| (path, SourceText::NotReadableHere))
                .collect()
        },
        Vec::new(),
        BTreeSet::new(),
    );
    overview(&folder, &day("2026-12-24"))
}

fn document_text(place: &str, claims: &[&str], questions: usize) -> String {
    use std::fmt::Write as _;

    let kind = place
        .split('/')
        .next()
        .expect("a place")
        .trim_end_matches('s');
    let mut text = format!("---\ntype: {kind}\ntitle: {place}\nsummary: S.\n");
    if !claims.is_empty() {
        text.push_str("claims:\n");
    }
    for claim in claims {
        let (says, answer) = claim.split_once(' ').expect("says and answer");
        let key = if answer.contains('/') {
            format!("to: organization/{answer}")
        } else {
            format!("value: {answer}")
        };
        write!(
            text,
            "  - says: {says}\n    {key}\n    basis: written\n    when: 2026-12-15\n    source: sources/memo.md\n    quote: \"{answer}\"\n"
        )
        .expect("a string takes text");
    }
    text.push_str("---\n\n## Summary\n\n## Open questions\n\n");
    for question in 0..questions {
        writeln!(text, "- Question {question}?").expect("a string takes text");
    }
    text.push_str("\n## My reading\n");
    text
}

/// `attached/all` for each kind of finding: answers that differ, promises past due, old paper,
/// secondhand stances, open questions, relations nobody answered.
fn table(overview: &Overview) -> String {
    let held: HashSet<&str> = overview
        .work_bands
        .iter()
        .flat_map(|band| band.holds.iter().map(|held| held.slug.as_str()))
        .collect();
    let of = |slugs: Vec<&String>| {
        let attached = slugs
            .iter()
            .filter(|slug| held.contains(slug.as_str()))
            .count();
        format!("{attached}/{}", slugs.len())
    };
    let works = overview
        .documents
        .iter()
        .filter(|document| document.kind == DocumentType::Work)
        .count();
    [
        format!("{works} works, {} on top", overview.work_bands.len()),
        of(overview
            .accounts_differ
            .iter()
            .map(|row| &row.slug)
            .collect()),
        of(overview.past_due.iter().map(|row| &row.slug).collect()),
        of(overview
            .paper_out_of_date
            .iter()
            .map(|row| &row.slug)
            .collect()),
        of(overview.secondhand.iter().map(|row| &row.slug).collect()),
        of(overview
            .documents
            .iter()
            .flat_map(|document| document.open_questions.iter().map(|_| &document.slug))
            .collect()),
        of(overview.not_known.iter().map(|row| &row.slug).collect()),
    ]
    .join(" | ")
}

#[test]
fn each_sample_folder_attaches_as_much_as_the_table_says() {
    assert_eq!(
        table(&committed("flow-folder", "2026-12-05")),
        "11 works, 3 on top | 2/2 | 1/1 | 0/0 | 0/0 | 0/0 | 8/14"
    );
    assert_eq!(
        table(&committed("today-folder", "2026-12-10")),
        "2 works, 2 on top | 1/1 | 1/1 | 0/0 | 0/0 | 5/6 | 1/1"
    );
    assert_eq!(
        table(&committed("folder", "2026-11-25")),
        "1 works, 1 on top | 3/4 | 0/1 | 2/3 | 0/1 | 0/2 | 0/3"
    );
    assert_eq!(
        table(&shop()),
        "7 works, 2 on top | 1/1 | 0/1 | 0/0 | 0/0 | 2/2 | 2/2"
    );
}

#[test]
fn every_finding_is_under_one_work_or_among_the_unattached() {
    for answer in [
        committed("flow-folder", "2026-12-05"),
        committed("today-folder", "2026-12-10"),
        committed("folder", "2026-11-25"),
        shop(),
    ] {
        let mut placed: Vec<&str> = answer
            .work_bands
            .iter()
            .flat_map(|band| band.holds.iter().map(|held| held.slug.as_str()))
            .chain(answer.unattached.iter().map(String::as_str))
            .collect();
        placed.sort_unstable();
        let once: BTreeSet<&str> = placed.iter().copied().collect();
        assert_eq!(placed.len(), once.len(), "a document is placed twice");
        let found = answer
            .accounts_differ
            .iter()
            .map(|row| &row.slug)
            .chain(answer.past_due.iter().map(|row| &row.slug))
            .chain(answer.paper_out_of_date.iter().map(|row| &row.slug))
            .chain(answer.secondhand.iter().map(|row| &row.slug))
            .chain(answer.not_known.iter().map(|row| &row.slug));
        for slug in found {
            assert!(once.contains(slug.as_str()), "{slug} is on no band");
        }
    }
}

#[test]
fn a_shared_system_names_its_other_work_and_the_unattached_lead_with_what_differs() {
    let today = committed("today-folder", "2026-12-10");
    let shared: Vec<(&str, &str, &[String])> = today
        .work_bands
        .iter()
        .flat_map(|band| {
            band.holds
                .iter()
                .filter(|held| !held.also_in.is_empty())
                .map(|held| (band.work.as_str(), held.slug.as_str(), &held.also_in[..]))
        })
        .collect();
    let refunds = ["organization/work/refunds".to_string()];
    // The system both works use, and the documents that are about it alone.
    let expected = [
        "organization/decisions/budget",
        "organization/systems/claims-db",
        "organization/commitments/kickoff-notes",
        "organization/commitments/vendor-memo",
    ]
    .map(|slug| ("organization/work/intake", slug, &refunds[..]));
    assert_eq!(shared, expected);
    assert_eq!(
        committed("folder", "2026-11-25").unattached,
        [
            "organization/commitments/ledger-access",
            "organization/roles/claims-team-lead",
            "organization/goals/faster-refunds",
            "organization/decisions/vendor-choice",
            "organization/systems/ledger",
            "organization/roles/ops-manager",
        ]
    );
}
