//! The graph queries that list many nodes and edges answer the storefront sample within the reply
//! budget, name each node once in `nodesBySlug`, and say when and how far their lists were cut.

#![expect(
    clippy::disallowed_methods,
    clippy::disallowed_types,
    reason = "these tests start the program"
)]

mod support;

use std::path::Path;
use std::time::Duration;

use serde::Deserialize;
use serde_json::Value;
use serde_json::value::RawValue;
use support::{INITIALIZED, Live, call, initialize, repository_root, run_to_end, storefront};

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

/// The same operations on Atlas's own vault, whose answers are cut more than the sample's.
const ATLAS_CALLS: [&str; 6] = [
    r#"{"operation":"project_scope"}"#,
    r#"{"operation":"reachability","slug":"ontology-atlas"}"#,
    r#"{"operation":"pattern_walk","slug":"ontology-atlas","pattern":["domains","capabilities","elements"]}"#,
    r#"{"operation":"subgraph","slug":"ontology-atlas"}"#,
    r#"{"operation":"containment_tree"}"#,
    r#"{"operation":"communities"}"#,
];

/// The most calls a chain of `nextCall`s may take before one fits.
const MOST_STEPS: usize = 5;

const WAIT: Duration = Duration::from_secs(30);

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

/// `from` copied into a new folder, so a query that writes runtime state writes it there.
fn copied(from: &Path) -> tempfile::TempDir {
    fn copy_into(from: &Path, to: &Path) {
        std::fs::create_dir_all(to).expect("a folder");
        for entry in std::fs::read_dir(from).expect("a folder").flatten() {
            let path = entry.path();
            let target = to.join(entry.file_name());
            if path.is_dir() {
                copy_into(&path, &target);
            } else {
                std::fs::copy(&path, &target).expect("a copy");
            }
        }
    }
    let folder = tempfile::tempdir().expect("a folder");
    copy_into(from, folder.path());
    folder
}

/// A cut reply's `nextCall` is never the call itself and its answer is strictly smaller, so an
/// agent that follows it reaches an answer that fits in a few calls instead of asking forever.
#[test]
fn every_next_call_reads_on_with_a_smaller_answer_until_one_fits() {
    let atlas = repository_root().join("docs/ontology");
    let mut followed = 0;
    for (vault, calls) in [(atlas.as_path(), ATLAS_CALLS), (&storefront(), CALLS)] {
        let folder = copied(vault);
        let path = folder.path().to_string_lossy().into_owned();
        let mut live = Live::start(&[("OATLAS_VAULT", path.as_str())]);
        live.send(&initialize("2025-06-18"));
        live.send(INITIALIZED);
        live.next_line(WAIT).expect("initialize is answered");
        let mut id = 2;
        for first in calls {
            let mut arguments: Value = serde_json::from_str(first).expect("arguments");
            let mut cut_from: Option<u64> = None;
            for step in 0.. {
                assert!(
                    step < MOST_STEPS,
                    "{first}: no answer fits after {step} calls"
                );
                live.send(&call(id, "query_ontology", &arguments.to_string()));
                id += 1;
                let reply: Line =
                    serde_json::from_str(&live.next_line(WAIT).expect("an answer")).expect("json");
                let reply_bytes = reply.result.get().len();
                assert!(
                    reply_bytes <= BUDGET_BYTES,
                    "{arguments}: {reply_bytes} bytes"
                );
                let result: Value = serde_json::from_str(reply.result.get()).expect("a result");
                let answer = &result["structuredContent"];
                assert_ne!(answer["ok"], Value::Bool(false), "{arguments}: {answer}");
                let whole_bytes = answer["narrowedToFit"]["fullBytes"]
                    .as_u64()
                    .unwrap_or(reply_bytes as u64);
                if let Some(before) = cut_from {
                    assert!(
                        whole_bytes < before,
                        "{first}: {arguments} answers {whole_bytes} bytes, not fewer than {before}"
                    );
                }
                let Some(next) = answer.pointer("/narrowedToFit/nextCall/arguments") else {
                    break;
                };
                assert_ne!(next, &arguments, "{first}: the nextCall is the call");
                followed += 1;
                cut_from = Some(whole_bytes);
                arguments = next.clone();
            }
        }
    }
    assert!(followed > 0, "no answer was cut");
}
