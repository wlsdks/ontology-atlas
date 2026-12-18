//! The health of the notes a window holds: the checks, the missing domain links and the islands,
//! by the app's own rule for names and without the identity check a compile makes.

mod support;

use ontology_graph::{
    FolderHealth, HealthVerdict, MissingDomainLink, Operation, QueryRequest, compile,
    folder_health, run_query,
};
use support::{PlantedVault, plant};

fn note(slug: &str, kind: &str, lines: &str) -> (String, String) {
    (
        format!("{slug}.md"),
        format!("---\nkind: {kind}\n{lines}---\n\nBody.\n"),
    )
}

fn list(key: &str, items: &[String]) -> String {
    let lines: String = items.iter().map(|item| format!("  - {item}\n")).collect();
    format!("{key}:\n{lines}")
}

fn health(vault: &PlantedVault) -> FolderHealth<'_> {
    folder_health(&vault.documents)
}

fn check(health: &FolderHealth<'_>, id: &str) -> (&'static str, usize) {
    let HealthVerdict { status, count, .. } = *health
        .checks
        .iter()
        .find(|check| check.id == id)
        .expect("a check of that name");
    (status, count)
}

/// `size` capabilities that each depend on all the others.
fn mutually_dependent(size: usize) -> Vec<(String, String)> {
    let slug = |number: usize| format!("capabilities/c{number:02}");
    (0..size)
        .map(|own| {
            let others: Vec<String> = (0..size).filter(|other| *other != own).map(slug).collect();
            note(&slug(own), "capability", &list("depends_on", &others))
        })
        .collect()
}

#[test]
fn every_cycle_of_seven_mutually_dependent_capabilities_is_counted_once() {
    let vault = plant(&mutually_dependent(7));
    let found = health(&vault);
    assert_eq!(check(&found, "dependency_cycles"), ("fail", 2365));
    assert!(!found.dependency_cycles_partial);
}

#[test]
fn a_count_that_spent_its_budget_is_named_a_floor() {
    let vault = plant(&mutually_dependent(11));
    let found = health(&vault);
    assert!(found.dependency_cycles_partial);
    assert_eq!(check(&found, "dependency_cycles").0, "fail");
}

#[test]
fn two_names_of_one_dependency_make_one_cycle() {
    let vault = plant(&[
        note(
            "capabilities/pay",
            "capability",
            "depends_on: [capabilities/refund, refund]\n",
        ),
        note(
            "capabilities/refund",
            "capability",
            "dependencies: [capabilities/pay]\n",
        ),
    ]);
    assert_eq!(check(&health(&vault), "dependency_cycles"), ("fail", 1));
}

#[test]
fn a_capability_that_names_itself_twice_is_one_cycle() {
    let vault = plant(&[
        note(
            "domains/core",
            "domain",
            "capabilities: [capabilities/loop]\n",
        ),
        note(
            "capabilities/loop",
            "capability",
            "domain: domains/core\ndepends_on: [capabilities/loop, loop]\n",
        ),
    ]);
    let found = health(&vault);
    assert_eq!(check(&found, "dependency_cycles"), ("fail", 1));
    assert_eq!(found.status, "needs_attention");
}

#[test]
fn a_search_cut_to_steps_that_close_counts_what_the_whole_search_counts() {
    // Two rings joined by a detour of ten, which no cycle of eight can take.
    let slug = |number: usize| format!("capabilities/c{number:02}");
    let ring = [(0, 1), (1, 2), (2, 0), (2, 3), (3, 4), (4, 2), (4, 0)];
    let detour = (5..15).map(|number| (number, number + 1));
    let edges: Vec<(usize, usize)> = ring
        .into_iter()
        .chain([(3, 5), (15, 0)])
        .chain(detour)
        .collect();
    let files: Vec<(String, String)> = (0..16)
        .map(|own| {
            let targets: Vec<String> = edges
                .iter()
                .filter(|(from, _)| *from == own)
                .map(|(_, to)| slug(*to))
                .collect();
            note(
                &slug(own),
                "capability",
                &format!(
                    "uid: {}\n{}",
                    support::uid(own),
                    list("depends_on", &targets)
                ),
            )
        })
        .collect();
    let vault = plant(&files);
    let graph = compile(&vault.documents).expect("compiles");
    let request = QueryRequest::new(Operation::parse("cycles").expect("an operation"));
    let answer = run_query(&graph, &request).expect("answers");
    let written = answer_format::json::to_string(&answer).expect("writes");
    let written: serde_json::Value = serde_json::from_str(&written).expect("is JSON");

    let counted = check(&health(&vault), "dependency_cycles").1;
    assert_eq!(serde_json::json!(counted), written["totalCycles"]);
    assert!(counted > 0);
}

#[test]
fn a_domain_links_its_members_by_any_name_and_by_the_right_relation() {
    let vault = plant(&[
        note(
            "domains/핵심",
            "domain",
            "capabilities: [결제, 결제]\ncontains: [저장]\nelements: [capabilities/wrong]\n",
        ),
        note("capabilities/결제", "capability", "domain: 핵심\n"),
        note("elements/저장", "element", "domain: domains/핵심\n"),
        note("capabilities/wrong", "capability", "domain: 핵심\n"),
        note("elements/unlinked", "element", "domain: 핵심\n"),
    ]);
    let found = health(&vault);
    let missing = |slug| MissingDomainLink {
        slug,
        domain: "domains/핵심",
    };
    assert_eq!(
        found.missing_domain_links,
        [missing("capabilities/wrong"), missing("elements/unlinked")]
    );
}

#[test]
fn an_element_another_node_holds_is_still_missing_from_its_domain() {
    let vault = plant(&[
        note(
            "domains/core",
            "domain",
            "capabilities: [capabilities/pay]\n",
        ),
        note(
            "capabilities/pay",
            "capability",
            "domain: domains/core\nelements: [elements/queue]\n",
        ),
        note("elements/queue", "element", "domain: domains/core\n"),
    ]);
    let found = health(&vault);
    assert_eq!(check(&found, "relation_recommendations"), ("warn", 1));
    assert_eq!(check(&found, "components"), ("pass", 1));
}

#[test]
fn every_member_of_a_domain_of_ten_thousand_stays_linked() {
    let slugs: Vec<String> = (0..10_000).map(|at| format!("elements/e{at}")).collect();
    let mut files = vec![note("domains/core", "domain", &list("elements", &slugs))];
    files.extend(
        slugs
            .iter()
            .map(|slug| note(slug, "element", "domain: core\n")),
    );
    let vault = plant(&files);
    let found = health(&vault);
    assert_eq!(found.missing_domain_links, []);
    assert_eq!(check(&found, "vault_present"), ("pass", 10_001));
    assert_eq!(found.status, "healthy");
}

#[test]
fn a_name_two_notes_share_reaches_neither_and_each_fault_is_an_issue() {
    let vault = plant(&[
        note("domains/pay", "domain", ""),
        note("capabilities/pay", "capability", "relates: [pay, gone]\n"),
        note(
            "elements/code",
            "element",
            "elements: [src/pay.ts]\nthis line is not a key\n",
        ),
        ("notes/plain.md".to_string(), "Plain text.\n".to_string()),
    ]);
    let found = health(&vault);
    assert_eq!(check(&found, "vault_present"), ("pass", 3));
    assert_eq!(check(&found, "unresolved_edges"), ("warn", 2));
    assert_eq!(
        check(&found, "compile_issues"),
        ("warn", 4),
        "the shared name, its reference, the name no note has and the unreadable line"
    );
}

#[test]
fn an_exact_slug_names_a_domain_that_a_shared_name_does_not() {
    let vault = plant(&[
        note("pay", "domain", "capabilities: [capabilities/pay]\n"),
        note("capabilities/pay", "capability", "domain: pay\n"),
    ]);
    let found = health(&vault);
    assert_eq!(found.missing_domain_links, []);
    assert_eq!(
        check(&found, "unresolved_edges"),
        ("warn", 1),
        "an edge asks for a name only one note has"
    );
}

#[test]
fn islands_are_the_groups_beside_the_largest_without_the_folder_readme() {
    let vault = plant(&[
        note(
            "domains/a",
            "domain",
            "capabilities: [capabilities/b, capabilities/c]\n",
        ),
        note("capabilities/b", "capability", ""),
        note("capabilities/c", "capability", ""),
        note("elements/z", "element", "relates: [elements/y]\n"),
        note("elements/y", "element", ""),
        note("elements/x", "element", ""),
        note("README", "vault-readme", ""),
    ]);
    let found = health(&vault);
    assert_eq!(
        found.islands,
        [vec!["elements/y", "elements/z"], vec!["elements/x"]]
    );
    assert_eq!(check(&found, "components"), ("info", 3));
    assert_eq!(found.status, "healthy");
}

#[test]
fn a_folder_without_a_node_fails() {
    let vault = plant(&[("plain.md".to_string(), "Plain text.\n".to_string())]);
    let found = health(&vault);
    assert_eq!(check(&found, "vault_present"), ("fail", 0));
    assert_eq!(found.status, "needs_attention");
    assert!(found.islands.is_empty());
}
