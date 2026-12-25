//! `maintenance_plan` with `touching`: a write asks only about the nodes it just changed, so the
//! steps it names are about those nodes and no others, whatever the rest of the vault needs.

mod support;

use ontology_graph::{Operation, QueryRequest, run_query};
use serde_json::Value;
use support::{compiled, node};

fn files(count: usize) -> Vec<(String, String)> {
    (0..count)
        .map(|number| {
            (
                format!("capabilities/n{number:03}.md"),
                node(number, "capability", ""),
            )
        })
        .collect()
}

fn plan(touching: Option<Vec<&str>>) -> Vec<Value> {
    let graph = compiled(&files(30));
    let mut request =
        QueryRequest::new(Operation::parse("maintenance_plan").expect("an operation"));
    request.limit = Some(100);
    request.selection.arguments.touching =
        touching.map(|slugs| slugs.into_iter().map(str::to_string).collect());
    let answer = run_query(&graph, &request).expect("answers");
    let text = answer_format::json::to_string(&answer).expect("writes");
    let parsed: Value = serde_json::from_str(&text).expect("json");
    parsed
        .get("actions")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

#[test]
fn only_steps_about_the_touched_nodes_are_planned() {
    let whole = plan(None);
    let touched = plan(Some(vec!["capabilities/n007"]));
    assert!(
        whole.len() > touched.len(),
        "the vault needs work beyond one node"
    );
    assert!(
        !touched.is_empty(),
        "the touched node has a step of its own"
    );
    for action in &touched {
        assert!(
            action.to_string().contains("capabilities/n007"),
            "a step about another node: {action}"
        );
    }
}

fn answer_for(touching: &str, limit: usize) -> Value {
    answer_about(&files(30), touching, limit)
}

fn answer_about(notes: &[(String, String)], touching: &str, limit: usize) -> Value {
    let graph = compiled(notes);
    let mut request =
        QueryRequest::new(Operation::parse("maintenance_plan").expect("an operation"));
    request.limit = Some(limit);
    request.selection.arguments.touching = Some(vec![touching.to_string()]);
    let answer = run_query(&graph, &request).expect("answers");
    let text = answer_format::json::to_string(&answer).expect("writes");
    serde_json::from_str(&text).expect("json")
}

#[test]
fn a_page_of_one_still_counts_every_step_about_a_node_the_scan_reaches_late() {
    let whole = answer_for("capabilities/n029", 100);
    let counted = whole["summary"]["filteredActions"]
        .as_u64()
        .expect("a count");
    assert!(counted >= 1, "the touched node has a step of its own");
    let page = answer_for("capabilities/n029", 1);
    assert_eq!(page["actions"].as_array().map(Vec::len), Some(1));
    assert_eq!(
        page["summary"]["filteredActions"].as_u64(),
        Some(counted),
        "a page of one must not shorten the count of steps about the node"
    );
}

/// Every kind of step is looked for about the touched node itself, not among the first few hundred
/// of the whole vault, so the last node of a large vault is told what the first one is.
#[test]
fn a_node_after_hundreds_that_need_the_same_steps_is_told_its_own() {
    let last = "capabilities/n599";
    let kinds = |count: usize, touching: &str| -> Vec<String> {
        let answer = answer_about(&files(count), touching, 100);
        let mut kinds: Vec<String> = answer["actions"]
            .as_array()
            .expect("actions")
            .iter()
            .filter_map(|action| action["kind"].as_str().map(str::to_string))
            .collect();
        kinds.sort_unstable();
        kinds
    };
    let alone = kinds(1, "capabilities/n000");
    assert!(
        alone.iter().any(|kind| kind == "unassigned_node"),
        "{alone:?}"
    );
    assert_eq!(kinds(600, last), alone);
}

/// The shortest cycles of the vault do not crowd out the one the touched node is part of.
#[test]
fn a_long_cycle_through_the_touched_node_is_named_among_many_short_ones() {
    let depends_on = |number: usize| format!("dependencies: [capabilities/n{number:04}]\n");
    let mut notes: Vec<(String, String)> = (0..1_200)
        .map(|number| {
            (
                format!("capabilities/n{number:04}.md"),
                node(number, "capability", &depends_on(number ^ 1)),
            )
        })
        .collect();
    notes.extend((1_200..1_203).map(|number| {
        let next = if number == 1_202 { 1_200 } else { number + 1 };
        (
            format!("capabilities/n{number:04}.md"),
            node(number, "capability", &depends_on(next)),
        )
    }));
    let answer = answer_about(&notes, "capabilities/n1201", 100);
    let has_cycle = answer["actions"]
        .as_array()
        .expect("actions")
        .iter()
        .any(|action| action["kind"] == "break_dependency_cycle");
    assert!(has_cycle, "{}", answer["summary"]);
}
