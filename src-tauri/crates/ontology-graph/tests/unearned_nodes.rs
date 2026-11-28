//! `maintenance_plan`'s `retire_unearned_node`: the construction rules can make an empty bridge
//! under a capability, and a weaker model drops the "move the children first" half of the advice,
//! so the whole sentence an agent reads is held here. A childless capability is usually healthy;
//! the control case keeps the step from burying the one real row.

mod support;

use ontology_graph::{run_query, Operation, QueryRequest};
use serde_json::Value;
use support::{compiled, uid};

fn file(slug: &str, number: usize, kind: &str, lines: &str) -> (String, String) {
    (
        format!("{slug}.md"),
        format!(
            "---\nuid: {}\nkind: {kind}\ntitle: Node {number}\n{lines}---\n\nWritten up by a person, with prose of its own.\n",
            uid(number)
        ),
    )
}

fn unearned(host_lines: &str) -> Vec<Value> {
    let graph = compiled(&[
        file(
            "domains/d",
            1,
            "domain",
            "capabilities:\n  - capabilities/host\n",
        ),
        file(
            "capabilities/host",
            2,
            "capability",
            &format!("domain: domains/d\nelements:\n  - elements/e1\n{host_lines}"),
        ),
        file("elements/e1", 3, "element", "domain: domains/d\n"),
        file(
            "capabilities/bridge",
            4,
            "capability",
            "domain: domains/d\nelements: []\n",
        ),
    ]);
    let mut request =
        QueryRequest::new(Operation::parse("maintenance_plan").expect("an operation"));
    request.limit = Some(25);
    let answer = run_query(&graph, &request).expect("answers");
    let text = answer_format::json::to_string(&answer).expect("writes");
    let parsed: Value = serde_json::from_str(&text).expect("json");
    parsed
        .get("actions")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|action| action.get("kind").and_then(Value::as_str) == Some("retire_unearned_node"))
        .collect()
}

#[test]
fn an_empty_bridge_under_its_own_kind_is_named_with_the_whole_advice_and_never_executed() {
    let rows = unearned("contains:\n  - capabilities/bridge\n");
    assert_eq!(rows.len(), 1, "{rows:?}");
    assert_eq!(rows[0]["node"]["slug"], "capabilities/bridge");
    assert_eq!(
        rows[0]["reason"],
        "capabilities/bridge sits under \"capabilities/host\", a node of its own kind, but groups nothing: \
         it has no children that resolve to real nodes. A bridge node earns its place by holding the children \
         it was created for. Either patch_concept the children that share its behavior to point at it, or \
         delete_concept it; an empty layer adds a hop to every path through it and answers no question."
    );
    // Review only: a ready-made delete_concept call would turn an advisory into an accident.
    assert_eq!(rows[0]["executable"], false);
}

#[test]
fn a_written_capability_with_no_children_yet_is_not_named() {
    assert_eq!(unearned(""), Vec::<Value>::new());
}
