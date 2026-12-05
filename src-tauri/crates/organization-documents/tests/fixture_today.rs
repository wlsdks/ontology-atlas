//! How sure each answer is, what might break and Today's answer for the committed fixture folder
//! `fixtures/today-folder`, today 2026-12-10, held to `fixtures/organization-certainty.json` and
//! `fixtures/organization-today.json` (the person last looked on 2026-12-01 and sits in the
//! engineer's seat). Each rule's case sits beside a neighbour it does not hold for.

use std::path::Path;

use confined_files::VaultRoot;
use organization_documents::{
    organization_certainty, organization_risks, organization_today, read_folder, AnswerCertainty,
    FolderRead, Mine, OrganizationToday, RiskKind, Step,
};

const TODAY: &str = "2026-12-10";
const SINCE: &str = "2026-12-01";
const ENGINEER: &str = "organization/roles/engineer";

fn fixture_folder() -> FolderRead {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/today-folder");
    VaultRoot::open(&folder_path)
        .map(|root| read_folder(&root))
        .unwrap_or_default()
}

fn today_of(since: Option<&str>, seat: Option<&str>) -> OrganizationToday {
    organization_today(&fixture_folder(), TODAY, since, seat)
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
        json(&organization_certainty(&fixture_folder(), TODAY)),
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
    let certainty = organization_certainty(&fixture_folder(), TODAY);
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
    assert_eq!(organization_risks(&fixture_folder(), TODAY), today.risks);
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
            (RiskKind::ThinLoadBearing, "roles/claims-lead"),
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
    // seats grant access to, and a thin answer on a document three others link to.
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
    ] {
        assert!(!about_any.contains(&neighbour), "{neighbour}");
    }
    assert_eq!(today.risks[6].reasons.len(), 4);
    assert_eq!(today.risks[7].linked_from, 6);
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
    let arrived = |slug: &str, says: &str| {
        today
            .new
            .answers
            .iter()
            .find(|answer| {
                answer.document.slug == format!("organization/{slug}") && answer.says == says
            })
            .map(|answer| answer.arrived.as_str())
    };
    // Written on 2026-11-30, read on 2026-12-03: new by the read log.
    assert_eq!(arrived("work/intake", "done_by"), Some("2026-12-03"));
    // Said on 2026-12-09 in a file no read entry names: new by its own day.
    assert_eq!(arrived("work/intake", "needs"), Some("2026-12-09"));
    // Said on 2026-11-20, read on 2026-11-21.
    assert_eq!(arrived("commitments/ledger-access", "due"), None);
    assert_eq!(
        today
            .new
            .answers
            .first()
            .map(|answer| answer.arrived.as_str()),
        Some("2026-12-09")
    );

    assert_eq!(today.to_ask.questions.len(), 4);
    assert_eq!(today.to_ask.total, 6);
    assert!(today
        .to_ask
        .questions
        .iter()
        .all(|question| question.on_risk));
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
    let every = organization_certainty(&fixture_folder(), TODAY)
        .answers
        .len();
    assert_eq!(today.new.answers.len(), every);
    let since_last_look = today_of(Some(SINCE), Some(ENGINEER));
    assert!(!since_last_look.new.from_first_read);
    assert!(since_last_look.new.answers.len() < every);
}
