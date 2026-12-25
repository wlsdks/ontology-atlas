//! An agent's write, judged before it reaches the folder. Refused, so the write does not land:
//! a path outside `organization/<folder of its type>/<slug>.md` and `deliverables/<name>.md`, a
//! claim that gains or loses `ruled_out`, a `## My reading` or a deliverable's `## Mine` that is
//! not what was on disk, and a file on disk that cannot be read, so neither can be compared. Set
//! aside, so the write lands and the folder's next read leaves those claims out of every count:
//! everything else the shape and the quote check find, except a measure word's shape
//! ([`MEASURE_REFUSALS`]) on a measure word's claim the file on disk did not already break the
//! same way, which is refused so every reading the write brings can be drawn. A deliverable has
//! nothing set aside: the folder's read reports a deliverable that breaks its shape.

use std::collections::{BTreeSet, HashMap};

use serde::Serialize;

use crate::deliverable_file::{DELIVERABLES_DIR, MINE, is_deliverable_path};
use crate::document_judgement::{MEASURE_REFUSALS, Problem, cited_sources, judge_document};
use crate::folder_read::{FolderRead, folder_types};
use crate::order_judgement::{WorkClaims, order_problems};
use crate::organization_document::{OrganizationDocument, RawClaim, keeps_the_end_under};
use crate::shape::{
    DocumentType, JUDGED, MY_READING, MeasureWord, ORGANIZATION_DIR, RULED_OUT, SAMPLE, UNIT,
    type_of_document_slug,
};
use crate::source_text::SourceText;

/// What is at the path a write names, before the write.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CurrentFile<'a> {
    Absent,
    Text(&'a str),
    /// There, but not readable as text; the reason.
    Unreadable(&'a str),
}

/// The problems of one write: `refused` stops it, `set_aside` does not.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteJudgement {
    pub refused: Vec<Problem>,
    pub set_aside: Vec<Problem>,
}

/// The slug of `path` when it names a document an agent may write.
fn writable_slug(path: &str) -> Option<&str> {
    let slug = path.strip_suffix(".md")?;
    type_of_document_slug(slug).map(|_| slug)
}

/// Every claim carrying `ruled_out`, as its sorted fields, sorted: the rulings a write must keep.
fn rulings(document: &OrganizationDocument) -> Vec<Vec<(String, String)>> {
    let mut rulings: Vec<Vec<(String, String)>> = document
        .claims()
        .iter()
        .filter(|claim| claim.has(RULED_OUT))
        .map(fields_as_text)
        .collect();
    rulings.sort();
    rulings
}

fn fields_as_text(claim: &RawClaim) -> Vec<(String, String)> {
    let mut fields: Vec<(String, String)> = claim
        .fields
        .iter()
        .flatten()
        .map(|(key, value)| (key.clone(), format!("{value:?}")))
        .collect();
    fields.sort();
    fields
}

/// Judges writing `text` at `path`, where `current` is, into `folder`. `read_sources` reads each
/// cited source the folder read did not.
pub fn judge_write(
    path: &str,
    text: &str,
    current: CurrentFile<'_>,
    folder: &FolderRead,
    read_sources: impl FnOnce(BTreeSet<String>) -> HashMap<String, SourceText>,
) -> WriteJudgement {
    if is_deliverable_path(path) {
        return judge_deliverable_write(path, text, current);
    }
    let Some(slug) = writable_slug(path) else {
        return WriteJudgement {
            refused: vec![Problem::new(
                path,
                "outside-organization",
                format!(
                    "an agent writes only {ORGANIZATION_DIR}/<folder of its type>/<slug>.md or {DELIVERABLES_DIR}/<name>.md"
                ),
            )],
            set_aside: Vec::new(),
        };
    };
    let on_disk = match current {
        CurrentFile::Absent => None,
        CurrentFile::Text(text) => match OrganizationDocument::read(text) {
            Ok(document) => Some((text, document)),
            Err(reason) => return refused_unreadable(slug, &reason.to_string()),
        },
        CurrentFile::Unreadable(reason) => return refused_unreadable(slug, reason),
    };
    let mut refused = Vec::new();
    let written = OrganizationDocument::read(text);
    let written_rulings = written.as_ref().map_or_default(rulings);
    let disk_rulings = on_disk
        .as_ref()
        .map_or_default(|(_, document)| rulings(document));
    if written_rulings != disk_rulings {
        refused.push(Problem::new(
            slug,
            "ruling-changed",
            "only a person adds or removes ruled_out",
        ));
    }
    let disk_text = on_disk.as_ref().map_or("", |(text, _)| *text);
    if !keeps_the_end_under(MY_READING, disk_text, text) {
        refused.push(Problem::new(
            slug,
            "reading-changed",
            "an agent never writes under ## My reading",
        ));
    }
    let document = match written {
        Ok(document) => document,
        Err(reason) => {
            return WriteJudgement {
                refused,
                set_aside: vec![Problem::new(slug, "unreadable", reason.to_string())],
            };
        }
    };
    let mut types = folder_types(
        folder
            .documents
            .iter()
            .map(|read| (read.slug.as_str(), &read.document)),
    );
    types.insert(
        slug.to_string(),
        document.text("type").and_then(DocumentType::parse),
    );
    let unread: BTreeSet<String> = cited_sources(&document)
        .filter(|source| source.starts_with("sources/") && !folder.sources.contains_key(*source))
        .map(str::to_string)
        .collect();
    let mut sources = read_sources(unread);
    for source in cited_sources(&document) {
        if let Some(text) = folder.sources.get(source) {
            sources.insert(source.to_string(), text.clone());
        }
    }
    let already: Vec<(Vec<(String, String)>, String)> =
        on_disk.as_ref().map_or_default(|(_, disk)| {
            judge_document(slug, disk, &types, &sources)
                .problems
                .into_iter()
                .filter_map(|problem| measure_shape_problem(disk, problem))
                .collect()
        });
    let judgement = judge_document(slug, &document, &types, &sources);
    let order = if judgement.kind == Some(DocumentType::Work) {
        order_problems_of_write(slug, &judgement.claims, folder)
    } else {
        Vec::new()
    };
    let (measure_refusals, mut set_aside): (Vec<Problem>, Vec<Problem>) =
        judgement.problems.into_iter().partition(|problem| {
            measure_shape_problem(&document, problem.clone())
                .is_some_and(|claim_and_code| !already.contains(&claim_and_code))
        });
    set_aside.extend(order);
    refused.extend(measure_refusals);
    WriteJudgement { refused, set_aside }
}

/// The order problems of the written work document `slug`, whose kept claims are `claims`, among
/// the folder's other work documents as the folder's read kept them. Set aside like every shape
/// problem, never refused: they depend on other documents, which a later write of the same turn
/// may bring, and the folder's next read judges them again.
fn order_problems_of_write(
    slug: &str,
    claims: &[crate::Claim],
    folder: &FolderRead,
) -> Vec<Problem> {
    let mut works: Vec<WorkClaims<'_>> = folder
        .documents
        .iter()
        .filter(|read| read.slug != slug && read.judgement.kind == Some(DocumentType::Work))
        .map(|read| WorkClaims {
            slug: &read.slug,
            claims: &read.judgement.claims,
        })
        .collect();
    works.push(WorkClaims { slug, claims });
    let written = works.len() - 1;
    order_problems(&works)
        .into_iter()
        .filter(|found| found.document == written)
        .map(|found| found.problem)
        .collect()
}

/// The key a measure-shape code is about, for the codes a key's own value can cause.
fn key_of_code(code: &str) -> Option<&'static str> {
    match code {
        "unit-not-on-measure" => Some(UNIT),
        "sample-not-on-reading" | "bad-sample" => Some(SAMPLE),
        "judged-not-on-target" | "bad-date:judged" => Some(JUDGED),
        _ => None,
    }
}

/// When `problem` is a measure word's shape on one of the four words' claims, that claim's fields
/// and the problem's code. A measure key on another claim (`unit` on a fact) is set aside as any
/// unknown key is, and a measure key written empty as an empty `since` or `until` is.
fn measure_shape_problem(
    document: &OrganizationDocument,
    problem: Problem,
) -> Option<(Vec<(String, String)>, String)> {
    if !MEASURE_REFUSALS.contains(&problem.code.as_str()) {
        return None;
    }
    let (_, number) = problem.location.rsplit_once(" claim ")?;
    let claim = document
        .claims()
        .get(number.parse::<usize>().ok()?.checked_sub(1)?)?;
    let written_empty = key_of_code(&problem.code)
        .and_then(|key| claim.get(key))
        .is_some_and(|value| !value.is_filled());
    if written_empty {
        return None;
    }
    claim
        .text("says")
        .and_then(MeasureWord::parse)
        .map(|_| (fields_as_text(claim), problem.code))
}

/// A deliverable may be written in full, except for the engineer's own `## Mine` and a `kind:`
/// key: a deliverable names its kind under `type:`, and a `kind:` in any file makes the folder's
/// shape read as a codebase map.
fn judge_deliverable_write(path: &str, text: &str, current: CurrentFile<'_>) -> WriteJudgement {
    let on_disk = match current {
        CurrentFile::Absent => "",
        CurrentFile::Text(current) => current,
        CurrentFile::Unreadable(reason) => return refused_unreadable(path, reason),
    };
    let mut refused = Vec::new();
    if !keeps_the_end_under(MINE, on_disk, text) {
        refused.push(Problem::new(
            path,
            "mine-changed",
            format!("an agent never writes under ## {MINE}"),
        ));
    }
    let keyed_kind = OrganizationDocument::read(text)
        .is_ok_and(|frontmatter| frontmatter.keys.iter().any(|(key, _)| key == "kind"));
    if keyed_kind {
        refused.push(Problem::new(
            path,
            "deliverable-kind-key",
            "a deliverable names its kind under type: (weekly, scope or field-note), never kind:",
        ));
    }
    WriteJudgement {
        refused,
        set_aside: Vec::new(),
    }
}

fn refused_unreadable(slug: &str, reason: &str) -> WriteJudgement {
    WriteJudgement {
        refused: vec![Problem::new(
            slug,
            "current-unreadable",
            format!(
                "the file on disk cannot be read, so its rulings and reading cannot be kept: {reason}"
            ),
        )],
        set_aside: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folder_read::judge_folder;

    const PATH: &str = "organization/decisions/refunds.md";
    const SOURCE: &str = "sources/notes.md";

    fn document(ruled_out: Option<&str>, reading: &str, quote: &str) -> String {
        let ruling = ruled_out.map_or_default(|day| format!("    ruled_out: {day}\n"));
        format!(
            "---\ntype: decision\ntitle: Refunds\nsummary: Who approves.\nclaims:\n  - says: threshold\n    value: \"500\"\n    basis: seen\n    when: 2026-11-20\n{ruling}    source: {SOURCE}\n    quote: \"{quote}\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n{reading}"
        )
    }

    /// The codes refused, then the codes set aside.
    fn codes(path: &str, text: &str, current: CurrentFile<'_>) -> (Vec<String>, Vec<String>) {
        let folder = judge_folder(Vec::new(), |_| HashMap::new(), Vec::new(), BTreeSet::new());
        let read = |cited: BTreeSet<String>| {
            cited
                .into_iter()
                .map(|path| {
                    (
                        path,
                        SourceText::Squashed("above 500 it goes to finance".into()),
                    )
                })
                .collect()
        };
        let judged = judge_write(path, text, current, &folder, read);
        let codes =
            |problems: Vec<Problem>| problems.into_iter().map(|problem| problem.code).collect();
        (codes(judged.refused), codes(judged.set_aside))
    }

    const NONE: [&str; 0] = [];

    #[test]
    fn a_new_well_formed_document_may_be_written() {
        assert_eq!(
            codes(PATH, &document(None, "", "above 500"), CurrentFile::Absent),
            (vec![], vec![])
        );
    }

    #[test]
    fn a_write_outside_a_type_folder_is_refused() {
        for path in [
            "notes.md",
            "organization/_log.md",
            "organization/people/dana.md",
            "sources/a.md",
            "organization/decisions/../x.md",
            "organization/decisions/refunds.txt",
        ] {
            let (refused, set_aside) =
                codes(path, &document(None, "", "above 500"), CurrentFile::Absent);
            assert_eq!(refused, ["outside-organization"], "{path}");
            assert_eq!(set_aside, NONE, "{path}");
        }
    }

    #[test]
    fn adding_or_removing_a_ruling_is_refused() {
        let ruled = document(Some("2026-11-21"), "", "above 500");
        let plain = document(None, "", "above 500");
        assert_eq!(
            codes(PATH, &ruled, CurrentFile::Text(&plain)).0,
            ["ruling-changed"]
        );
        assert_eq!(
            codes(PATH, &plain, CurrentFile::Text(&ruled)).0,
            ["ruling-changed"]
        );
        assert_eq!(
            codes(PATH, &ruled, CurrentFile::Text(&ruled)),
            (vec![], vec![])
        );
        let broken = "---\ntype: [decision\n---\n\n## My reading\n";
        assert_eq!(
            codes(PATH, broken, CurrentFile::Text(&ruled)),
            (vec!["ruling-changed".into()], vec!["unreadable".into()]),
            "a text that cannot be read keeps no ruling"
        );
    }

    #[test]
    fn a_write_that_renames_a_ruled_out_fact_by_case_alone_is_refused() {
        let as_fact = |text: String, name: &str| {
            text.replace(
                "  - says: threshold\n",
                &format!("  - says: fact\n    name: {name}\n"),
            )
        };
        let ruled = as_fact(
            document(Some("2026-11-21"), "", "above 500"),
            "refunds above 500",
        );
        let recased = as_fact(
            document(Some("2026-11-21"), "", "above 500"),
            "Refunds Above 500",
        );
        assert_eq!(
            codes(PATH, &recased, CurrentFile::Text(&ruled)).0,
            ["ruling-changed"]
        );
        assert_eq!(codes(PATH, &ruled, CurrentFile::Text(&ruled)).0, NONE);
    }

    #[test]
    fn writing_under_my_reading_is_refused_down_to_the_end_of_the_file() {
        let mine = document(None, "My own note.\n", "above 500");
        assert_eq!(
            codes(PATH, &mine, CurrentFile::Absent).0,
            ["reading-changed"]
        );
        assert_eq!(
            codes(
                PATH,
                &document(None, "", "above 500"),
                CurrentFile::Text(&mine)
            )
            .0,
            ["reading-changed"]
        );
        assert_eq!(
            codes(PATH, &mine, CurrentFile::Text(&mine)),
            (vec![], vec![])
        );
        let later = document(None, "Mine.\n\n## Later\nAfter the call.\n", "above 500");
        assert_eq!(
            codes(PATH, &later, CurrentFile::Text(&later)),
            (vec![], vec![])
        );
        let spaced = mine.replace("## My reading\n", "## My reading \n");
        assert_ne!(spaced, mine);
        assert_eq!(
            codes(
                PATH,
                &document(None, "", "above 500"),
                CurrentFile::Text(&spaced)
            )
            .0,
            ["reading-changed"],
            "a space after the heading leaves the section the person's"
        );
        let changed_after_the_sub_heading = later.replace("After the call.", "Rewritten.");
        assert_eq!(
            codes(
                PATH,
                &changed_after_the_sub_heading,
                CurrentFile::Text(&later)
            ),
            (vec!["reading-changed".into()], vec![])
        );
    }

    #[test]
    fn a_quote_not_in_its_source_or_a_link_to_a_document_not_written_yet_is_set_aside() {
        assert_eq!(
            codes(PATH, &document(None, "", "above 900"), CurrentFile::Absent),
            (vec![], vec!["quote-not-in-source".into()])
        );
        let forward = document(None, "", "above 500").replace(
            "  - says: threshold\n    value: \"500\"\n",
            "  - says: decided_by\n    to: organization/roles/finance-lead\n",
        );
        assert_eq!(
            codes(PATH, &forward, CurrentFile::Absent),
            (vec![], vec!["target-missing".into()])
        );
    }

    #[test]
    fn a_fence_that_is_never_closed_leaves_no_persons_text_open_to_an_agent() {
        let judged = |path: &str, on_disk: &str, written: &str| {
            codes(path, written, CurrentFile::Text(on_disk)).0
        };
        for fence in ["```\nlog line\n", "- a step\n\n      ```\n"] {
            let week = format!("## One\n{fence}\n## Mine\nMy own note.\n");
            assert_eq!(
                judged("deliverables/week.md", &week, "## One\nRewritten.\n"),
                ["mine-changed"]
            );
            let kept = format!("{week}\n").replace("## One", "## First");
            assert_eq!(judged("deliverables/week.md", &week, &kept), NONE);
            let document = document(None, &format!("{fence}\n## My reading\nMine.\n"), "");
            let rewritten = document.replace("Mine.", "Not theirs.");
            assert_eq!(judged(PATH, &document, &rewritten), ["reading-changed"]);
        }
    }

    #[test]
    fn a_deliverable_write_that_changes_mine_is_refused_and_any_other_change_is_not() {
        const DELIVERABLE: &str = "deliverables/2026-11-25-weekly.md";
        let weekly = |line: &str, mine: &str| {
            format!(
                "---\ntype: weekly\ntitle: Week\nwritten: 2026-11-25\n---\n\n## Where things stand\n\n- {line}\n\n## Mine\n{mine}"
            )
        };
        let on_disk = weekly("About 3,000 a month.", "Ask Dana first.\n");
        let judged = |text: &str, current: CurrentFile<'_>| codes(DELIVERABLE, text, current);
        assert_eq!(
            judged(
                &weekly("About 3,500 a month.", "Ask Dana first.\n"),
                CurrentFile::Text(&on_disk)
            ),
            (vec![], vec![])
        );
        for changed in [
            weekly("About 3,000 a month.", "Ask Rui first.\n"),
            weekly("About 3,000 a month.", ""),
            on_disk.replace("## Mine\n", ""),
        ] {
            assert_eq!(
                judged(&changed, CurrentFile::Text(&on_disk)),
                (vec!["mine-changed".into()], vec![]),
                "{changed}"
            );
        }
        assert_eq!(
            judged(
                &weekly("New.", "Mine from the start.\n"),
                CurrentFile::Absent
            )
            .0,
            ["mine-changed"]
        );
        assert_eq!(
            judged("not even a deliverable", CurrentFile::Absent),
            (vec![], vec![])
        );
        assert_eq!(
            judged(
                &on_disk,
                CurrentFile::Unreadable("the file is not UTF-8 text")
            )
            .0,
            ["current-unreadable"]
        );
        assert_eq!(
            judged(
                &on_disk.replace("type: weekly", "kind: weekly"),
                CurrentFile::Text(&on_disk)
            )
            .0,
            ["deliverable-kind-key"]
        );
        assert_eq!(
            codes("deliverables/_template.md", &on_disk, CurrentFile::Absent).0,
            ["outside-organization"]
        );
    }

    #[test]
    fn a_reading_that_is_not_a_plain_number_is_refused_and_its_quote_off_by_a_word_is_set_aside() {
        const GOAL: &str = "organization/goals/faster.md";
        let goal = |value: &str, quote: &str| {
            format!(
                "---\ntype: goal\ntitle: Faster\nsummary: Sooner.\nclaims:\n  - says: reading\n    name: days to decide\n    value: \"{value}\"\n    basis: seen\n    when: 2026-11-20\n    source: {SOURCE}\n    quote: \"{quote}\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n"
            )
        };
        assert_eq!(
            codes(GOAL, &goal("14", "above 500"), CurrentFile::Absent),
            (vec![], vec![])
        );
        assert_eq!(
            codes(GOAL, &goal("about 14", "above 500"), CurrentFile::Absent),
            (vec!["measure-value-not-a-number".into()], vec![])
        );
        assert_eq!(
            codes(GOAL, &goal("14", "above 900"), CurrentFile::Absent),
            (vec![], vec!["quote-not-in-source".into()])
        );
        let on_a_decision = goal("14", "above 500").replace("type: goal", "type: decision");
        assert_eq!(
            codes(PATH, &on_a_decision, CurrentFile::Absent),
            (vec!["measure-not-on-goal".into()], vec![])
        );
    }

    #[test]
    fn a_bad_measure_claim_already_on_disk_is_set_aside_and_one_the_write_brings_is_refused() {
        const GOAL: &str = "organization/goals/faster.md";
        let reading = |value: &str| {
            format!(
                "  - says: reading\n    name: days to decide\n    value: \"{value}\"\n    basis: seen\n    when: 2026-11-20\n    source: {SOURCE}\n    quote: \"above 500\"\n"
            )
        };
        let goal = |claims: &[String]| {
            format!(
                "---\ntype: goal\ntitle: Faster\nsummary: Sooner.\nclaims:\n{}---\n\n## Summary\n\n## Open questions\n\n## My reading\n",
                claims.concat()
            )
        };
        let on_disk = goal(&[reading("about 14")]);
        let added = goal(&[reading("about 14"), reading("12")]);
        assert_eq!(
            codes(GOAL, &added, CurrentFile::Text(&on_disk)),
            (vec![], vec!["measure-value-not-a-number".into()])
        );
        assert_eq!(
            codes(GOAL, &added, CurrentFile::Text(&goal(&[reading("12")]))),
            (vec!["measure-value-not-a-number".into()], vec![]),
            "the same bad reading brought by the write"
        );
        let changed = goal(&[reading("about 15"), reading("12")]);
        assert_eq!(
            codes(GOAL, &changed, CurrentFile::Text(&on_disk)),
            (vec!["measure-value-not-a-number".into()], vec![]),
            "another bad reading in its place"
        );
    }

    #[test]
    fn a_unit_on_a_fact_is_set_aside_and_on_a_reading_is_refused() {
        let on_a_fact = document(None, "", "above 500")
            .replace("    basis: seen\n", "    unit: days\n    basis: seen\n");
        assert_eq!(
            codes(PATH, &on_a_fact, CurrentFile::Absent),
            (vec![], vec!["unit-not-on-measure".into()])
        );
        let goal = "---\ntype: goal\ntitle: Faster\nsummary: Sooner.\nclaims:\n  - says: reading\n    name: days to decide\n    value: \"14\"\n    unit: days\n    basis: seen\n    when: 2026-11-20\n    source: sources/notes.md\n    quote: \"above 500\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n";
        assert_eq!(
            codes("organization/goals/faster.md", goal, CurrentFile::Absent),
            (vec!["unit-not-on-measure".into()], vec![])
        );
    }

    #[test]
    fn a_measure_key_written_empty_is_set_aside_as_an_empty_since_is_and_a_bad_one_refused() {
        const GOAL: &str = "organization/goals/faster.md";
        let goal = |says: &str, value: &str, extra: &str| {
            format!(
                "---\ntype: goal\ntitle: Faster\nsummary: Sooner.\nclaims:\n  - says: {says}\n    name: days to decide\n    value: \"{value}\"\n{extra}    basis: seen\n    when: 2026-11-20\n    source: {SOURCE}\n    quote: \"above 500\"\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n"
            )
        };
        let set_aside = |code: &str| (Vec::<String>::new(), vec![code.to_string()]);
        let refused = |code: &str| (vec![code.to_string()], Vec::<String>::new());
        assert_eq!(
            codes(
                GOAL,
                &goal("measure", "days", "    since:\n"),
                CurrentFile::Absent
            ),
            set_aside("bad-date:since")
        );
        for empty in ["", " \"\""] {
            let cases = [
                (
                    "reading",
                    "14",
                    format!("    sample:{empty}\n"),
                    "bad-sample",
                ),
                (
                    "at_most",
                    "10",
                    format!("    judged:{empty}\n"),
                    "bad-date:judged",
                ),
                (
                    "reading",
                    "14",
                    format!("    unit:{empty}\n"),
                    "unit-not-on-measure",
                ),
                (
                    "measure",
                    "days",
                    format!("    sample:{empty}\n"),
                    "sample-not-on-reading",
                ),
            ];
            for (says, value, extra, code) in cases {
                assert_eq!(
                    codes(GOAL, &goal(says, value, &extra), CurrentFile::Absent),
                    set_aside(code),
                    "{says} {extra}"
                );
            }
            assert_eq!(
                codes(
                    GOAL,
                    &goal("measure", "days", &format!("    unit:{empty}\n")),
                    CurrentFile::Absent
                ),
                (vec![], vec![]),
                "an empty unit is no unit"
            );
        }
        assert_eq!(
            codes(
                GOAL,
                &goal("reading", "14", "    sample: many\n"),
                CurrentFile::Absent
            ),
            refused("bad-sample")
        );
        assert_eq!(
            codes(
                GOAL,
                &goal("at_most", "10", "    judged: soon\n"),
                CurrentFile::Absent
            ),
            refused("bad-date:judged")
        );
    }

    #[test]
    fn a_file_on_disk_that_cannot_be_read_refuses_the_write() {
        let text = document(None, "", "above 500");
        for current in [
            CurrentFile::Text("---\ntype: [decision\n---\n"),
            CurrentFile::Text("no frontmatter at all\n"),
            CurrentFile::Unreadable("the file is not UTF-8 text"),
        ] {
            assert_eq!(
                codes(PATH, &text, current),
                (vec!["current-unreadable".into()], vec![]),
                "{current:?}"
            );
        }
    }

    #[test]
    fn a_then_across_processes_in_a_write_is_set_aside_and_a_then_inside_one_is_not() {
        let work = |claims: &[String]| {
            let listed = if claims.is_empty() {
                "claims: []\n".to_string()
            } else {
                format!("claims:\n{}", claims.concat())
            };
            format!(
                "---\ntype: work\ntitle: T\nsummary: S.\n{listed}---\n\n## Summary\n\n## Open questions\n\n## My reading\n"
            )
        };
        let link = |says: &str, to: &str| {
            format!(
                "  - says: {says}\n    to: organization/work/{to}\n    basis: written\n    when: 2025-06-01\n    source: {SOURCE}\n    quote: \"above 500\"\n"
            )
        };
        let documents = [
            ("claims", work(&[])),
            ("sales", work(&[])),
            ("check", work(&[link("part_of", "claims")])),
            ("offer", work(&[link("part_of", "sales")])),
        ];
        let folder = judge_folder(
            documents
                .iter()
                .map(|(name, text)| {
                    (
                        format!("organization/work/{name}"),
                        OrganizationDocument::read(text.as_str())
                            .map_err(|reason| reason.to_string()),
                    )
                })
                .collect(),
            |cited| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::NotReadableHere))
                    .collect()
            },
            Vec::new(),
            BTreeSet::new(),
        );
        let judged = |then: &str| {
            let text = work(&[link("part_of", "claims"), link("then", then)]);
            let read = |cited: BTreeSet<String>| {
                cited
                    .into_iter()
                    .map(|path| (path, SourceText::Squashed("above 500".into())))
                    .collect()
            };
            let judged = judge_write(
                "organization/work/pay.md",
                &text,
                CurrentFile::Absent,
                &folder,
                read,
            );
            let codes = |problems: Vec<Problem>| {
                problems
                    .into_iter()
                    .map(|problem| problem.code)
                    .collect::<Vec<_>>()
            };
            (codes(judged.refused), codes(judged.set_aside))
        };
        assert_eq!(
            judged("offer"),
            (vec![], vec!["then-across-processes".to_string()])
        );
        assert_eq!(judged("check"), (vec![], vec![]));
        assert_eq!(
            judged("claims"),
            (vec![], vec!["then-with-own-process".to_string()])
        );
    }
}
