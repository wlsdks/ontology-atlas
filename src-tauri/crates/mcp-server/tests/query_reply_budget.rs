//! The graph queries that list many nodes and edges answer the storefront sample within the reply
//! budget, name each node once in `nodesBySlug`, and say when and how far their lists were cut.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program"
)]

mod support;

use serde::Deserialize;
use serde_json::Value;
use serde_json::value::RawValue;
use support::{INITIALIZED, call, initialize, run_to_end};

/// `QUERY_REPLY_BUDGET_BYTES` in `src/tools/reply_bytes.rs`.
const BUDGET_BYTES: usize = 48 * 1024;

const CALLS: [&str; 6] = [
    r#"{"operation":"project_scope"}"#,
    r#"{"operation":"reachability","slug":"capabilities/checkout"}"#,
    r#"{"operation":"pattern_walk","slug":"storefront","pattern":["domains","capabilities"]}"#,
    r#"{"operation":"subgraph","slug":"capabilities/checkout"}"#,
    r#"{"operation":"containment_tree"}"#,
    r#"{"operation":"communities"}"#,
];

#[derive(Deserialize)]
struct Line {
    id: u32,
    result: Box<RawValue>,
}

/// Whether `value` holds, outside the table, an object that is a whole node.
fn holds_a_node(value: &Value) -> bool {
    match value {
        Value::Object(members) => {
            members.contains_key("uid") && members.contains_key("kind")
                || members
                    .iter()
                    .any(|(key, value)| key != "nodesBySlug" && holds_a_node(value))
        }
        Value::Array(items) => items.iter().any(holds_a_node),
        _ => false,
    }
}

#[test]
fn every_listing_query_fits_the_budget_and_names_each_node_once() {
    let mut input = initialize("2025-06-18");
    input.push_str(INITIALIZED);
    for (index, arguments) in CALLS.iter().enumerate() {
        let id = u32::try_from(index).expect("a small index") + 2;
        input.push_str(&call(id, "query_ontology", arguments));
    }
    let run = run_to_end(&[], input.as_bytes());
    let mut cut = 0;
    for line in &run.lines {
        let line: Line = serde_json::from_str(line).expect("an answer line");
        if line.id < 2 {
            continue;
        }
        let arguments = CALLS[usize::try_from(line.id - 2).expect("an index")];
        let reply_bytes = line.result.get().len();
        assert!(
            reply_bytes <= BUDGET_BYTES,
            "{arguments}: the reply is {reply_bytes} bytes, over the {BUDGET_BYTES}-byte budget"
        );
        let result: Value = serde_json::from_str(line.result.get()).expect("a result");
        assert_ne!(
            result["isError"],
            Value::Bool(true),
            "{arguments}: {result}"
        );
        let answer = &result["structuredContent"];
        assert!(
            answer["nodesBySlug"].is_object(),
            "{arguments}: no node table"
        );
        assert!(
            !holds_a_node(answer),
            "{arguments}: a node outside nodesBySlug"
        );
        if let Some(narrowed) = answer.get("narrowedToFit") {
            cut += 1;
            assert!(narrowed["fullBytes"].as_u64() > Some(BUDGET_BYTES as u64));
            assert_eq!(narrowed["nextCall"]["tool"], "query_ontology");
            assert!(narrowed["nextCall"]["arguments"]["operation"].is_string());
        }
    }
    assert!(cut > 0, "the sample no longer exercises a cut");
}

#[test]
fn an_edge_names_its_nodes_by_slug_and_the_table_holds_them() {
    let mut input = initialize("2025-06-18");
    input.push_str(INITIALIZED);
    input.push_str(&call(
        2,
        "query_ontology",
        r#"{"operation":"project_scope","limit":5}"#,
    ));
    let run = run_to_end(&[], input.as_bytes());
    let answer: Value = run
        .lines
        .iter()
        .map(|line| serde_json::from_str::<Value>(line).expect("an answer line"))
        .find(|line| line["id"] == 2)
        .expect("the project_scope answer")["result"]["structuredContent"]
        .clone();
    assert!(answer.get("narrowedToFit").is_none(), "five rows fit");
    let table = answer["nodesBySlug"].as_object().expect("a node table");
    let edges = answer["edges"]["internal"]["edges"]
        .as_array()
        .expect("internal edges");
    assert_eq!(edges.len(), 5);
    for edge in edges {
        assert!(edge.get("fromNode").is_none() && edge.get("toNode").is_none());
        for end in ["from", "to"] {
            let slug = edge[end].as_str().expect("a slug");
            assert!(table[slug]["uid"].is_string(), "{slug} is not in the table");
            assert!(table[slug].get("slug").is_none(), "the slug is the key");
        }
    }
    for row in answer["nodes"]["rows"].as_array().expect("node rows") {
        assert!(table.contains_key(row.as_str().expect("a slug")));
    }
}
