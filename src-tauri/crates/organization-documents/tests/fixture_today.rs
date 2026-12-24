//! How sure each answer is, what might break and Today's answer for the committed fixture folder
//! `fixtures/today-folder`, today 2026-12-10, held to `fixtures/organization-certainty.json` and
//! `fixtures/organization-today.json` (the person last looked on 2026-12-01 and sits in the
//! engineer's seat). Each rule's case sits beside a neighbour it does not hold for.

#[path = "support/day.rs"]
mod day;

use std::path::Path;

use confined_files::VaultRoot;
use day::day;
use organization_documents::{
    AnswerCertainty, FolderRead, Mine, NEW_SHOWN, OrganizationToday, RiskKind, Step,
    organization_certainty, organization_risks, organization_today, read_folder,
};

const TODAY: &str = "2026-12-10";
const SINCE: &str = "2026-12-01";
const ENGINEER: &str = "organization/roles/engineer";

fn fixture_folder() -> FolderRead {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/today-folder");
    VaultRoot::open(&folder_path).map_or_default(|root| read_folder(&root))
}

fn today_of(since: Option<&str>, seat: Option<&str>) -> OrganizationToday {
    organization_today(&fixture_folder(), &day(TODAY), since, seat)
}

fn json(value: &impl serde::Serialize) -> serde_json::Value {
    serde_json::to_value(value).expect("the answer is JSON")
}

#[test]
fn the_fixture_folder_reads_without_a_problem() {
    let folder = fixture_folder();
    let problems: Vec<_> = folder
        .documents
        .iter()
        .flat_map(|read| &read.judgement.problems)
        .collect();
    assert_eq!(folder.documents.len(), 23);
    assert!(problems.is_empty(), "{problems:?}");
    assert!(folder.unreadable.is_empty());
}

#[test]
fn how_sure_every_standing_answer_is_is_the_golden_file() {
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-certainty.json")).unwrap();
    assert_eq!(
        json(&organization_certainty(&fixture_folder(), &day(TODAY))),
        golden
    );
}

#[test]
fn todays_answer_is_the_golden_file() {
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-today.json")).unwrap();
    assert_eq!(json(&today_of(Some(SINCE), Some(ENGINEER))), golden);
}

/// The one answer of `slug`'s `says` naming `answer` (a slug or a literal).
fn answer<'a>(
    answers: &'a [AnswerCertainty],
    slug: &str,
    says: &str,
    named: &str,
) -> &'a AnswerCertainty {
    let slug = format!("organization/{slug}");
    answers
        .iter()
        .find(|answer| {
            answer.slug == slug
                && answer.says == says
                && answer.to.as_deref().unwrap_or(&answer.answer) == named
        })
        .expect("the fixture holds the answer")
}

#[test]
fn each_rule_of_how_sure_holds_beside_a_neighbour_it_does_not_hold_for() {
    let certainty = organization_certainty(&fixture_folder(), &day(TODAY));
    let answers = certainty.answers.as_slice();
    let team = "organization/units/claims-team";
    let step = |slug: &str, says: &str, named: &str| answer(answers, slug, says, named).step;

    let two_voices = answer(answers, "work/refunds", "done_by", team);
    let one_voice = answer(answers, "work/intake", "done_by", team);
    assert_eq!((two_voices.voices.len(), two_voices.step), (2, Step::Firm));
    assert_eq!((one_voice.voices.len(), one_voice.step), (1, Step::Stated));

    let own = answer(answers, "roles/engineer", "in", team);
    let another = answer(
        answers,
        "roles/ops-lead",
        "reports_to",
        "organization/roles/claims-lead",
    );
    assert_eq!((own.voices[0].own_ground, own.step), (true, Step::Stated));
    assert_eq!(
        (another.voices[0].own_ground, another.step),
        (false, Step::Thin)
    );

    let lead = "organization/roles/finance-lead";
    let inside = answer(answers, "decisions/vendor", "decided_by", lead);
    let outside = answer(answers, "decisions/budget", "decided_by", lead);
    assert_eq!(
        (inside.days_old, inside.fresh, inside.step),
        (60, true, Step::Stated)
    );
    assert_eq!(
        (outside.days_old, outside.fresh, outside.step),
        (61, false, Step::Thin)
    );
    let firm_once = answer(answers, "systems/claims-db", "owned_by", team);
    assert_eq!(
        (firm_once.voices.len(), firm_once.fresh, firm_once.step),
        (2, false, Step::Stated)
    );

    let differing = answer(answers, "decisions/refund-limit", "decided_by", lead);
    let alone = answer(
        answers,
        "decisions/intake-rules",
        "decided_by",
        "organization/roles/claims-lead",
    );
    assert_eq!(differing.step, Step::Differ);
    let both: Vec<&str> = differing
        .differing
        .iter()
        .filter_map(|other| other.to.as_deref())
        .collect();
    assert_eq!(both, ["organization/roles/claims-lead", lead]);
    assert_eq!((alone.step, alone.differing.len()), (Step::Stated, 0));

    assert_eq!(
        step("work/refunds", "uses", "organization/systems/ledger"),
        Step::Firm
    );
}

#[test]
fn the_risks_come_in_the_plans_order_and_leave_each_neighbour_out() {
    let today = today_of(Some(SINCE), Some(ENGINEER));
    assert_eq!(
        organization_risks(&fixture_folder(), &day(TODAY)),
        today_of(Some(SINCE), None).risks
    );
    let rows: Vec<(RiskKind, &str)> = today
        .risks
        .iter()
        .map(|risk| {
            (
                risk.kind,
                risk.about[0].slug.trim_start_matches("organization/"),
            )
        })
        .collect();
    assert_eq!(
        rows,
        [
            (RiskKind::Blocked, "commitments/ledger-access"),
            (RiskKind::Blocked, "commitments/sample-report"),
            (RiskKind::DifferingOnPath, "decisions/escalation"),
            (RiskKind::DifferingOnPath, "decisions/refund-limit"),
            (RiskKind::Opposed, "goals/faster-refunds"),
            (RiskKind::Opposed, "goals/faster-refunds"),
            (RiskKind::OneSeat, "roles/finance-lead"),
            (RiskKind::ThinLoadBearing, "decisions/budget"),
        ]
    );
    let late: Vec<(Option<i64>, Option<i64>)> = today.risks[..2]
        .iter()
        .map(|risk| (risk.days_late, risk.days_until))
        .collect();
    assert_eq!(late, [(Some(3), None), (None, Some(1))]);
    let pulls: Vec<&str> = today.risks[5]
        .about
        .iter()
        .map(|about| about.slug.as_str())
        .collect();
    assert_eq!(
        pulls,
        [
            "organization/goals/faster-refunds",
            "organization/goals/fewer-errors"
        ]
    );
    // The neighbours: a promise due in three days, a seat deciding two decisions, a system two
    // seats grant access to, a thin answer on a document three others link to, and a seat six
    // documents link to whose only thin answer is a fact heard once: where a seat sits or what
    // size its team is, nothing that links to it rests on.
    let about_any: Vec<&str> = today
        .risks
        .iter()
        .flat_map(|risk| &risk.about)
        .map(|about| about.slug.as_str())
        .collect();
    for neighbour in [
        "organization/commitments/vendor-memo",
        "organization/systems/claims-db",
        "organization/roles/engineer",
        "organization/roles/claims-lead",
    ] {
        assert!(!about_any.contains(&neighbour), "{neighbour}");
    }
    // Two seats say they decide the refund limit, so neither alone holds it.
    let held: Vec<&str> = today.risks[6]
        .about
        .iter()
        .map(|about| about.slug.trim_start_matches("organization/"))
        .collect();
    assert_eq!(
        held,
        [
            "roles/finance-lead",
            "decisions/budget",
            "decisions/vendor",
            "systems/ledger"
        ]
    );
    assert_eq!(today.risks[7].linked_from, 4);
    for risk in &today.risks {
        for ask in &risk.ask {
            assert!(
                ask.slug.starts_with("organization/roles/")
                    || ask.slug.starts_with("organization/units/"),
                "{}",
                ask.slug
            );
        }
    }
}

/// A promise as the test reads it: its slug, days late, days until and whose it is.
type PromiseRow<'a> = (&'a str, Option<i64>, Option<i64>, Option<Mine>);

#[test]
fn today_lists_promises_by_day_what_arrived_and_at_most_four_questions_of_six() {
    let today = today_of(Some(SINCE), Some(ENGINEER));
    let promises: Vec<PromiseRow<'_>> = today
        .promises
        .iter()
        .map(|promise| {
            (
                promise.commitment.slug.as_str(),
                promise.days_late,
                promise.days_until,
                promise.mine,
            )
        })
        .collect();
    assert_eq!(
        promises,
        [
            (
                "organization/commitments/ledger-access",
                Some(3),
                None,
                Some(Mine::Receive)
            ),
            (
                "organization/commitments/sample-report",
                None,
                Some(1),
                Some(Mine::Give)
            ),
            (
                "organization/commitments/vendor-memo",
                None,
                Some(3),
                Some(Mine::Receive)
            ),
        ]
    );
    // Every answer that arrived is counted; six are shown, the differing ones first.
    assert!(today.new.total > NEW_SHOWN);
    assert_eq!(today.new.answers.len(), NEW_SHOWN);
    assert_eq!(
        today.new.answers.first().map(|answer| answer.step),
        Some(Step::Differ)
    );

    assert_eq!(today.to_ask.questions.len(), 4);
    assert_eq!(today.to_ask.total, 6);
    assert!(
        today
            .to_ask
            .questions
            .iter()
            .all(|question| question.on_risk)
    );
    let by_seat: Vec<(&str, usize)> = today
        .to_ask
        .by_seat
        .iter()
        .map(|row| (row.seat.slug.as_str(), row.count))
        .collect();
    assert_eq!(
        by_seat,
        [
            ("organization/roles/claims-lead", 3),
            ("organization/roles/finance-lead", 2)
        ]
    );
    let waiting: Vec<&str> = today
        .drafts_waiting
        .iter()
        .map(|draft| draft.path.as_str())
        .collect();
    assert_eq!(waiting, ["deliverables/2026-12-08-weekly.md"]);
    assert_eq!(today.sources_unread, ["sources/2026-12-09-memo.md"]);
    assert_eq!(today.calm, None);
}

#[test]
fn the_persons_own_seat_is_never_one_to_ask_and_reads_as_theirs() {
    // The engineer promised the sample report: the risk asks nobody else and is theirs.
    let engineer = today_of(Some(SINCE), Some(ENGINEER));
    let sample = &engineer.risks[1];
    assert_eq!(
        sample.about[0].slug,
        "organization/commitments/sample-report"
    );
    assert!(sample.ask.is_empty());
    assert!(sample.mine);
    // Its neighbour, the ledger the finance lead owes, still asks the finance lead.
    let ledger = &engineer.risks[0];
    assert!(!ledger.mine);
    assert_eq!(ledger.ask[0].slug, "organization/roles/finance-lead");

    // Sitting in the claims lead's seat: no risk asks that seat, and its questions and its
    // count read as the person's own while the finance lead's do not.
    let lead = "organization/roles/claims-lead";
    let today = today_of(Some(SINCE), Some(lead));
    assert!(
        today
            .risks
            .iter()
            .all(|risk| risk.ask.iter().all(|asked| asked.slug != lead))
    );
    assert!(today.risks.iter().any(|risk| risk.mine));
    for question in &today.to_ask.questions {
        let asks_lead = question
            .ask
            .as_ref()
            .is_some_and(|asked| asked.slug == lead);
        assert_eq!(question.mine, asks_lead, "{}", question.text);
    }
    let mine: Vec<(&str, bool)> = today
        .to_ask
        .by_seat
        .iter()
        .map(|row| (row.seat.slug.as_str(), row.mine))
        .collect();
    assert_eq!(
        mine,
        [(lead, true), ("organization/roles/finance-lead", false)]
    );
}

#[test]
fn without_a_seat_that_is_a_role_no_promise_is_mine() {
    for seat in [
        None,
        Some("organization/units/finance"),
        Some("organization/roles/nobody"),
    ] {
        let today = today_of(Some(SINCE), seat);
        assert_eq!(today.seat, None, "{seat:?}");
        assert!(
            today.promises.iter().all(|promise| promise.mine.is_none()),
            "{seat:?}"
        );
    }
}

#[test]
fn on_the_first_open_new_counts_from_the_folders_first_read() {
    let today = today_of(None, Some(ENGINEER));
    assert!(today.new.from_first_read);
    assert_eq!(today.new.since.as_deref(), Some("2026-11-21"));
    let every = organization_certainty(&fixture_folder(), &day(TODAY))
        .answers
        .len();
    assert_eq!(today.new.total, every);
    assert!(today.new.every_answer_new);
    let since_last_look = today_of(Some(SINCE), Some(ENGINEER));
    assert!(!since_last_look.new.from_first_read);
    assert!(since_last_look.new.total < every);
    assert!(!since_last_look.new.every_answer_new);
}
