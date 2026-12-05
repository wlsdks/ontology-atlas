//! The flows of the committed fixture folder `fixtures/flow-folder`, today 2026-12-10, held to
//! `fixtures/organization-flow.json`, and its map graph held to `fixtures/organization-flow-map.json`:
//! the answers a Flow screen and the Map can be pointed at. One process has a manual's five steps
//! and an observed path of three that goes around two of them under a condition each, a loop, a
//! gate whose thresholds differ, a past-due commitment about a system a step uses, a goal that
//! changes a step with a measure, and a step no one is known to do; a second has one account.

use std::path::Path;

use confined_files::VaultRoot;
use organization_documents::{
    organization_flow, organization_graph, read_folder, Basis, FolderRead, OrganizationFlow,
    ProcessFlow,
};

const TODAY: &str = "2026-12-10";
const W: &str = "organization/work/";

fn fixture_folder() -> FolderRead {
    let folder_path = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/flow-folder");
    VaultRoot::open(&folder_path)
        .map(|root| read_folder(&root))
        .unwrap_or_default()
}

fn flow() -> OrganizationFlow {
    organization_flow(&fixture_folder(), TODAY)
}

fn work(name: &str) -> String {
    format!("{W}{name}")
}

fn process<'a>(flow: &'a OrganizationFlow, name: &str) -> &'a ProcessFlow {
    flow.processes
        .iter()
        .find(|process| process.slug == work(name))
        .expect("the process is in the answer")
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
fn the_fixture_folders_flow_is_the_golden_file() {
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-flow.json")).unwrap();
    assert_eq!(serde_json::to_value(flow()).unwrap(), golden);
}

#[test]
fn the_fixture_folders_map_draws_every_order_word_as_a_line() {
    let graph = organization_graph(&fixture_folder(), TODAY);
    let golden: serde_json::Value =
        serde_json::from_str(include_str!("fixtures/organization-flow-map.json")).unwrap();
    assert_eq!(serde_json::to_value(&graph).unwrap(), golden);
    for says in ["part_of", "then", "changes"] {
        assert!(graph.links.iter().any(|link| link.says == says), "{says}");
    }
}

#[test]
fn the_manuals_five_steps_are_in_order_and_the_two_nobody_was_seen_doing_are_only_written() {
    let flow = flow();
    assert_eq!(flow.processes.len(), 2);
    let claims = process(&flow, "handle-a-damage-claim");
    assert_eq!(flow.processes[0].slug, claims.slug, "the most steps first");
    let steps: Vec<(&str, usize, bool)> = claims
        .steps
        .iter()
        .map(|step| {
            (
                step.slug.trim_start_matches(W),
                step.layer,
                step.only_written,
            )
        })
        .collect();
    assert_eq!(
        steps,
        [
            ("register-the-claim", 0, false),
            ("check-the-policy", 1, true),
            ("inspect-the-photos", 2, false),
            ("assess-the-amount", 3, true),
            ("pay-the-claim", 4, false),
        ]
    );
    let counts: Vec<(Basis, usize)> = claims
        .count
        .by_basis
        .iter()
        .map(|count| (count.basis, count.steps))
        .collect();
    assert_eq!(counts, [(Basis::Written, 5), (Basis::Seen, 3)]);
    let differing: Vec<(&str, &[Basis])> = claims
        .count
        .differing_claims
        .iter()
        .map(|claim| (claim.value.as_str(), claim.bases.as_slice()))
        .collect();
    assert_eq!(differing, [("4", &[Basis::Said][..])]);
}

#[test]
fn the_seen_path_skips_a_step_under_each_condition_and_the_loop_returns() {
    let flow = flow();
    let claims = process(&flow, "handle-a-damage-claim");
    let arrow = |from: &str, to: &str| {
        claims
            .arrows
            .iter()
            .find(|arrow| arrow.from == work(from) && arrow.to == work(to))
            .expect("the arrow is in the answer")
    };
    let seen = arrow("register-the-claim", "inspect-the-photos");
    assert_eq!(seen.bases, [Basis::Seen]);
    assert_eq!(seen.skips, [work("check-the-policy")]);
    assert_eq!(
        seen.conditions
            .iter()
            .map(|condition| condition.condition.as_str())
            .collect::<Vec<_>>(),
        ["when the policy number is already on the form"]
    );
    assert!(seen.only_seen_or_said && !seen.only_written && !seen.returns);
    let to_payment = arrow("inspect-the-photos", "pay-the-claim");
    assert_eq!(to_payment.skips, [work("assess-the-amount")]);
    assert!(to_payment.only_seen_or_said);
    let back = arrow("assess-the-amount", "check-the-policy");
    assert!(back.returns && back.only_written && back.skips.is_empty());
    let written = arrow("register-the-claim", "check-the-policy");
    assert!(written.only_written && !written.only_seen_or_said && !written.returns);
    assert_eq!(
        claims.arrows.iter().filter(|arrow| arrow.returns).count(),
        1
    );
}

#[test]
fn the_rows_follow_the_case_and_the_step_no_one_is_known_to_do_sits_in_the_last() {
    let flow = flow();
    let claims = process(&flow, "handle-a-damage-claim");
    let rows: Vec<Option<&str>> = claims
        .rows
        .iter()
        .map(|row| {
            row.as_ref()
                .map(|row| row.slug.trim_start_matches("organization/roles/"))
        })
        .collect();
    assert_eq!(
        rows,
        [
            Some("intake-clerk"),
            Some("claims-handler"),
            Some("warehouse-desk"),
            Some("claims-team-lead"),
            None
        ]
    );
    let pay = claims.steps.last().expect("a last step");
    assert!(pay.no_doer && pay.row.is_none());
    let assess = &claims.steps[3];
    assert_eq!(assess.doers.len(), 2);
    assert_eq!(
        assess.row.as_deref(),
        Some("organization/roles/claims-handler")
    );
}

#[test]
fn what_hangs_on_the_process_is_its_gate_its_late_promise_and_the_goal_that_changes_a_step() {
    let flow = flow();
    let claims = process(&flow, "handle-a-damage-claim");
    let [gate] = claims.gates.as_slice() else {
        panic!("one gate: {:?}", claims.gates);
    };
    assert_eq!(gate.step, work("assess-the-amount"));
    assert_eq!(gate.thresholds.len(), 2);
    assert!(gate.thresholds_differ && !gate.decided_by_differs);
    let [commitment] = claims.commitments.as_slice() else {
        panic!("one commitment: {:?}", claims.commitments);
    };
    assert!(commitment.past_due);
    assert_eq!(commitment.about, "organization/systems/payment-system");
    let [goal] = claims.goals.as_slice() else {
        panic!("one goal: {:?}", claims.goals);
    };
    assert_eq!(goal.changes, [work("check-the-policy")]);
    assert_eq!(goal.measures.len(), 1);
    assert!(goal.measures[0].latest.is_some() && goal.measures[0].target.is_some());
}

#[test]
fn a_process_with_one_account_marks_nothing_and_work_with_no_steps_is_listed_apart() {
    let flow = flow();
    let policy = process(&flow, "open-a-policy");
    assert_eq!(policy.steps.len(), 2);
    assert!(policy.arrows.iter().all(|arrow| {
        !arrow.only_seen_or_said && !arrow.only_written && !arrow.returns && arrow.skips.is_empty()
    }));
    assert!(policy
        .steps
        .iter()
        .all(|step| !step.only_written && !step.no_doer));
    assert_eq!(policy.rows.len(), 1);
    let without: Vec<&str> = flow
        .without_steps
        .iter()
        .map(|work| work.slug.as_str())
        .collect();
    assert_eq!(without, [work("answer-customer-calls")]);
}
