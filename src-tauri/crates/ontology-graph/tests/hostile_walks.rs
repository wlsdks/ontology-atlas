//! Vaults built to hurt the walks of `query_ontology` that count and list what a node reaches: a
//! chain and a ring ten thousand long, and a hub fifty thousand nodes lean on. Every answer must
//! come back with exact totals, lists no longer than `limit`, and no recursion as deep as the graph.
//! A walk that also names the domain of every node it reaches must read each node's containment
//! once, not climb again from every node.

mod support;

use std::sync::{PoisonError, RwLock, RwLockReadGuard};

use ontology_graph::{
    compile, containment_reads, run_query, CompiledGraph, Direction, Operation, QueryRequest,
};
use support::{node, plant};

/// The counting test reads the process-wide containment counter, which its siblings here also
/// move, so it holds this lock alone while the others share it with each other.
static CONTAINMENT_READS: RwLock<()> = RwLock::new(());

fn sharing_containment_reads() -> RwLockReadGuard<'static, ()> {
    CONTAINMENT_READS
        .read()
        .unwrap_or_else(PoisonError::into_inner)
}

const CHAIN: usize = 10_000;
const MANY: usize = 50_000;

fn slug(number: usize) -> String {
    format!("capabilities/n{number:06}")
}

/// `count` capabilities, each naming under `key` whatever `targets(number)` gives.
fn vault(count: usize, key: &str, targets: impl Fn(usize) -> Vec<usize>) -> CompiledGraph {
    let files: Vec<(String, String)> = (0..count)
        .map(|number| {
            let lines: String = targets(number)
                .into_iter()
                .map(|target| format!("  - {}\n", slug(target)))
                .collect();
            let extra = if lines.is_empty() {
                String::new()
            } else {
                format!("{key}:\n{lines}")
            };
            (
                format!("{}.md", slug(number)),
                node(number, "capability", &extra),
            )
        })
        .collect();
    compile(&plant(&files).documents).expect("compiles")
}

fn call(operation: &str) -> QueryRequest {
    QueryRequest::new(Operation::parse(operation).expect("an operation the tool offers"))
}

fn at(operation: &str, number: usize) -> QueryRequest {
    QueryRequest {
        slug: Some(slug(number)),
        ..call(operation)
    }
}

fn answer(graph: &CompiledGraph, request: &QueryRequest) -> serde_json::Value {
    let answer = run_query(graph, request).expect("answers");
    let text = answer_format::json::to_string(&answer).expect("writes");
    serde_json::from_str(&text).expect("is JSON")
}

fn len(value: &serde_json::Value) -> usize {
    value.as_array().map_or(usize::MAX, Vec::len)
}

#[test]
fn a_chain_ten_thousand_long_is_walked_twenty_hops_and_no_further() {
    let _reads = sharing_containment_reads();
    let graph = vault(CHAIN, "dependencies", |number| {
        if number + 1 < CHAIN {
            vec![number + 1]
        } else {
            Vec::new()
        }
    });
    let reach = answer(
        &graph,
        &QueryRequest {
            depth: Some(20),
            direction: Some(Direction::Outgoing),
            limit: Some(5),
            ..at("reachability", 0)
        },
    );
    assert_eq!(reach["summary"]["reachableNodes"], 20);
    assert_eq!(len(&reach["paths"]["rows"]), 5);
    assert_eq!(reach["paths"]["limited"], true);

    let impact = answer(
        &graph,
        &QueryRequest {
            depth: Some(20),
            ..at("impact", CHAIN - 1)
        },
    );
    assert_eq!(impact["total"], 20);
    assert_eq!(len(&impact["nodes"]), 20);

    // Four hops of a pattern on a chain are one path, found without keeping a path per node.
    let pattern = answer(
        &graph,
        &QueryRequest {
            pattern: Some(vec!["depends_on".to_string(); 4]),
            ..at("pattern_walk", 5_000)
        },
    );
    assert_eq!(pattern["paths"]["total"], 1);
    assert_eq!(pattern["paths"]["rows"][0]["end"], slug(5_004));

    let lineage = answer(&graph, &at("lineage", 5_000));
    assert_eq!(len(&lineage["ancestors"]["nodes"]), 0);
}

#[test]
fn a_containment_ring_and_chain_ten_thousand_long_stop_at_the_depth() {
    let _reads = sharing_containment_reads();
    // The ring is longer than the depth, so the walk stops before it closes and says no cycle;
    // a short ring is closed within the depth and found once.
    let ring = vault(CHAIN, "contains", |number| vec![(number + 1) % CHAIN]);
    let tree = answer(&ring, &at("containment_tree", 0));
    assert_eq!(tree["emittedNodes"], 21);
    assert_eq!(len(&tree["cycles"]), 0);
    let short = vault(10, "contains", |number| vec![(number + 1) % 10]);
    let tree = answer(&short, &at("containment_tree", 0));
    assert_eq!(len(&tree["cycles"]), 1);
    assert_eq!(tree["cycles"][0]["from"], slug(9));
    assert_eq!(tree["cycles"][0]["to"], slug(0));

    let chain = vault(CHAIN, "contains", |number| {
        if number + 1 < CHAIN {
            vec![number + 1]
        } else {
            Vec::new()
        }
    });
    let tree = answer(&chain, &call("containment_tree"));
    assert_eq!(tree["emittedNodes"], 21);
    assert_eq!(len(&tree["cycles"]), 0);
}

fn cycles(
    graph: &CompiledGraph,
    search_budget: Option<usize>,
    max_hops: Option<usize>,
) -> serde_json::Value {
    answer(
        graph,
        &QueryRequest {
            search_budget,
            max_hops,
            ..call("cycles")
        },
    )
}

#[test]
fn a_fan_through_a_hub_costs_the_search_budget_not_the_hub_degree() {
    let _reads = sharing_containment_reads();
    // Twenty-five thousand nodes lean on a hub that leans on forty thousand others: every state
    // at the hub scanned its forty thousand edges, so the widest search took 17.6 seconds in a
    // test build to find no cycle. No node of an acyclic graph is on a cycle, so it now expands
    // no state at all.
    let (low, middle) = (40_000, 25_000);
    let hub = low + middle;
    let acyclic = |number: usize| match number {
        _ if number == hub => (0..low).collect(),
        _ if number >= low => vec![hub],
        _ => Vec::new(),
    };
    let fan = vault(hub + 1, "dependencies", acyclic);
    let found = cycles(&fan, Some(ontology_graph::SEARCH_BUDGET_MAX), Some(20));
    assert_eq!(found["expandedStates"], 0);
    assert_eq!(found["totalCycles"], 0);
    assert_eq!(found["exhaustive"], true);

    // With every low node leaning back on the hub the graph is one tangle of forty thousand
    // two-node cycles: the budget runs out, and the answer says its count is a lower bound.
    let tangle = vault(hub + 1, "dependencies", |number| {
        if number < low {
            vec![hub]
        } else {
            acyclic(number)
        }
    });
    let found = cycles(&tangle, Some(ontology_graph::SEARCH_BUDGET_MAX), Some(20));
    assert_eq!(found["expandedStates"], ontology_graph::SEARCH_BUDGET_MAX);
    assert_eq!(found["truncatedByBudget"], true);
    assert_eq!(found["totalCyclesExact"], false);
    assert_eq!(found["evidence"]["reason"], "search_budget");
    // The first start spends forty thousand states on the low nodes it can step to and back.
    assert_eq!(found["cycles"][0]["length"], 2);
    assert_eq!(found["limited"], true);
}

#[test]
fn a_hub_fifty_thousand_nodes_lean_on_is_counted_exactly_and_listed_within_limit() {
    let _reads = sharing_containment_reads();
    let graph = vault(MANY, "dependencies", |number| {
        if number == 0 {
            Vec::new()
        } else {
            vec![0]
        }
    });
    let limit = Some(10);
    let reach = answer(
        &graph,
        &QueryRequest {
            direction: Some(Direction::Incoming),
            depth: Some(1),
            limit,
            ..at("reachability", 0)
        },
    );
    assert_eq!(reach["summary"]["reachableNodes"], MANY - 1);
    assert_eq!(len(&reach["paths"]["rows"]), 10);
    assert_eq!(len(&reach["edges"]["rows"]), 10);

    let impact = answer(
        &graph,
        &QueryRequest {
            limit,
            ..at("impact", 0)
        },
    );
    assert_eq!(impact["total"], MANY - 1);
    assert_eq!(len(&impact["nodes"]), 10);
    assert_eq!(len(&impact["edges"]), 10);

    let blast = answer(
        &graph,
        &QueryRequest {
            limit,
            ..at("blast_radius", 0)
        },
    );
    assert_eq!(blast["summary"]["affectedNodes"], MANY - 1);
    assert_eq!(len(&blast["nodes"]["rows"]), 10);

    let subgraph = answer(
        &graph,
        &QueryRequest {
            depth: Some(1),
            limit,
            ..at("subgraph", 0)
        },
    );
    // The hub and the nine nearest of its dependents are shown, and the nine edges among them
    // are all of the edges among what is shown; every dependent is counted in the totals.
    assert_eq!(subgraph["totalNodes"], MANY);
    assert_eq!(len(&subgraph["nodes"]), 10);
    assert_eq!(len(&subgraph["edges"]), 9);
    assert_eq!(subgraph["totalEdges"], MANY - 1);
    assert_eq!(subgraph["limited"], true);

    let pattern = answer(
        &graph,
        &QueryRequest {
            pattern: Some(vec!["depends_on".to_string()]),
            direction: Some(Direction::Incoming),
            limit,
            ..at("pattern_walk", 0)
        },
    );
    assert_eq!(pattern["paths"]["limited"], true);
    assert_eq!(len(&pattern["paths"]["rows"]), 10);
    assert_eq!(pattern["layers"][0]["totalPaths"], 10);
}

#[test]
fn two_nodes_that_share_a_hub_are_explained_through_it() {
    let _reads = sharing_containment_reads();
    let graph = vault(MANY, "dependencies", |number| {
        if number == 0 {
            Vec::new()
        } else {
            vec![0]
        }
    });
    let explained = answer(
        &graph,
        &QueryRequest {
            from: Some(slug(1)),
            to: Some(slug(2)),
            ..call("explain_relation")
        },
    );
    assert_eq!(explained["commonNeighbors"]["total"], 1);
    assert_eq!(explained["commonNeighbors"]["rows"][0]["slug"], slug(0));
}

/// How many nodes' containment edges `request` reads to answer, with its answer.
fn containment_reads_of(
    graph: &CompiledGraph,
    request: &QueryRequest,
) -> (usize, serde_json::Value) {
    let before = containment_reads();
    let answered = answer(graph, request);
    (containment_reads() - before, answered)
}

/// Capabilities that each hold the next and each depend on one hub, with a domain over the first
/// when `under_a_domain`: a containment chain `count` long that either has no domain above it or
/// has one over all of it.
fn chain_leaning_on_a_hub(count: usize, under_a_domain: bool) -> CompiledGraph {
    let mut files: Vec<(String, String)> = (0..count)
        .map(|number| {
            let holds = if number + 1 < count {
                format!("contains:\n  - {}\n", slug(number + 1))
            } else {
                String::new()
            };
            (
                format!("{}.md", slug(number)),
                node(
                    number,
                    "capability",
                    &format!("{holds}dependencies:\n  - {}\n", slug(count)),
                ),
            )
        })
        .collect();
    files.push((format!("{}.md", slug(count)), node(count, "capability", "")));
    if under_a_domain {
        files.push((
            "domains/core.md".to_string(),
            node(
                count + 1,
                "domain",
                &format!("capabilities:\n  - {}\n", slug(0)),
            ),
        ));
    }
    compile(&plant(&files).documents).expect("compiles")
}

/// One project that holds `count` capabilities directly, with no domain between, each depending on
/// the first.
fn project_holding_without_a_domain(count: usize) -> CompiledGraph {
    let held: String = (0..count)
        .map(|number| format!("  - {}\n", slug(number)))
        .collect();
    let mut files: Vec<(String, String)> = (0..count)
        .map(|number| {
            let extra = if number == 0 {
                String::new()
            } else {
                format!("dependencies:\n  - {}\n", slug(0))
            };
            (
                format!("{}.md", slug(number)),
                node(number, "capability", &extra),
            )
        })
        .collect();
    files.push((
        "atlas.md".to_string(),
        node(count, "project", &format!("contains:\n{held}")),
    ));
    compile(&plant(&files).documents).expect("compiles")
}

#[test]
fn blast_radius_names_a_domain_for_every_node_reading_each_node_s_containment_once() {
    let _counting = CONTAINMENT_READS
        .write()
        .unwrap_or_else(PoisonError::into_inner);
    // A count needs no size to show: a chain of a thousand is half a million reads for a climb.
    let long = 1_000;
    // With no domain anywhere there is nothing to walk down from, so nothing is read.
    let chain = chain_leaning_on_a_hub(long, false);
    let (reads, blast) = containment_reads_of(&chain, &at("blast_radius", long));
    assert_eq!(blast["summary"]["affectedNodes"], long);
    assert_eq!(blast["summary"]["affectedDomains"], 0);
    assert_eq!(reads, 0, "a chain of {long} under no domain");

    // One walk down from the domain reads it and each node of the chain once; a climb from every
    // node would read the chain above it again.
    let domained = chain_leaning_on_a_hub(long, true);
    let (reads, blast) = containment_reads_of(&domained, &at("blast_radius", long));
    assert_eq!(blast["summary"]["affectedNodes"], long);
    assert_eq!(blast["byDomain"]["domains/core"], long);
    assert_eq!(reads, long + 1, "a chain of {long} under one domain");

    let project = project_holding_without_a_domain(MANY);
    let (reads, blast) = containment_reads_of(&project, &at("blast_radius", 0));
    assert_eq!(blast["summary"]["affectedNodes"], MANY - 1);
    assert_eq!(blast["summary"]["affectedDomains"], 0);
    assert_eq!(reads, 0, "a project of {MANY} with no domain");
}
