//! The selection operations on vaults built to hurt them: a dependency chain and a ring ten
//! thousand long, and a hub fifty thousand nodes depend on. Every operation must answer without
//! recursion as deep as the graph, and a list must stop at the limit the call gave it.

mod support;

use ontology_graph::{CompiledGraph, Operation, QueryRequest, compile, run_query};
use support::{held_in_memory, node, plant, planted_on_disk};

const LONG: usize = 10_000;
const HUB: usize = 50_000;
const LIMIT: usize = 5;
/// The operations that read the whole graph, with no node named.
const WHOLE_GRAPH: [&str; 7] = [
    "domain_matrix",
    "recommend_relations",
    "health",
    "growth_plan",
    "maintenance_plan",
    "workspace_brief",
    "similar_nodes",
];

fn slug(number: usize) -> String {
    format!("capabilities/n{number:06}")
}

fn files(count: usize, depends_on: impl Fn(usize) -> Vec<usize>) -> Vec<(String, String)> {
    (0..count)
        .map(|number| {
            let lines: String = depends_on(number)
                .into_iter()
                .map(|target| format!("  - {}\n", slug(target)))
                .collect();
            let extra = if lines.is_empty() {
                String::new()
            } else {
                format!("dependencies:\n{lines}")
            };
            (
                format!("{}.md", slug(number)),
                node(number, "capability", &extra),
            )
        })
        .collect()
}

fn vault(count: usize, depends_on: impl Fn(usize) -> Vec<usize>) -> CompiledGraph {
    compile(&plant(&files(count, depends_on)).documents).expect("compiles")
}

fn ask(graph: &CompiledGraph, operation: &str) -> String {
    let mut request = QueryRequest::new(Operation::parse(operation).expect("an operation"));
    request.limit = Some(LIMIT);
    request.slug = (operation == "similar_nodes").then(|| slug(0));
    request.selection.arguments.kind =
        (operation == "recommend_relations").then(|| "capability".to_string());
    let answer = run_query(graph, &request).expect("answers");
    answer_format::json::to_string(&answer).expect("writes")
}

/// A page that listed every node of the graph would be megabytes; one that obeys the limit is a few
/// dozen kilobytes however large the graph is.
const PAGE_BOUND: usize = 200_000;

/// The counting test reads the process-wide body-read counter, which its siblings here also move,
/// so it holds this lock alone while the others share it with each other.
static BODY_READS: std::sync::RwLock<()> = std::sync::RwLock::new(());

fn sharing_body_reads() -> std::sync::RwLockReadGuard<'static, ()> {
    BODY_READS
        .read()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

#[test]
fn a_ring_and_a_chain_ten_thousand_long_answer_every_operation_within_their_limit() {
    let _reads = sharing_body_reads();
    for (name, graph) in [
        ("ring", vault(LONG, |number| vec![(number + 1) % LONG])),
        (
            "chain",
            vault(LONG, |number| {
                if number + 1 < LONG {
                    vec![number + 1]
                } else {
                    Vec::new()
                }
            }),
        ),
    ] {
        for operation in WHOLE_GRAPH {
            let text = ask(&graph, operation);
            assert!(
                text.len() < PAGE_BOUND,
                "{operation} on the {name} wrote {} bytes",
                text.len()
            );
        }
    }
}

#[test]
fn a_hub_fifty_thousand_nodes_depend_on_is_listed_by_the_limit_not_by_its_degree() {
    let _reads = sharing_body_reads();
    let graph = vault(HUB, |number| if number == 0 { Vec::new() } else { vec![0] });
    for operation in WHOLE_GRAPH {
        let text = ask(&graph, operation);
        assert!(
            text.len() < PAGE_BOUND,
            "{operation} on the hub wrote {} bytes",
            text.len()
        );
    }
}

/// `maintenance_plan` looks at the body of every node in several checks, and a body the record did
/// not keep is a file read and a parse each time, so the plan reads each such body exactly once.
#[test]
fn maintenance_plan_on_the_hub_reads_each_body_once() {
    let graph = vault(HUB, |number| if number == 0 { Vec::new() } else { vec![0] });
    let _reads = BODY_READS
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let before = vault_document::body_reads();
    ask(&graph, "maintenance_plan");
    let reads = vault_document::body_reads() - before;
    assert_eq!(
        reads, HUB,
        "maintenance_plan read {reads} bodies for {HUB} nodes"
    );
}

/// The large vaults of these tests are held in memory, so this one reads the same files both ways:
/// a fault in reading a folder on disk, or an answer only memory gives, shows here.
#[test]
fn a_vault_held_in_memory_answers_as_its_files_on_disk_do() {
    let _reads = BODY_READS
        .write()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    // Every note leans on note 0, which leans back on the last, and every seventh on its neighbour.
    let files = files(500, |number| match number {
        0 => vec![499],
        _ if number % 7 == 0 => vec![0, number - 1],
        _ => vec![0],
    });
    let on_disk = planted_on_disk(&files);
    let in_memory = held_in_memory(&files);
    let [on_disk_graph, in_memory_graph] =
        [&on_disk, &in_memory].map(|vault| compile(&vault.documents).expect("compiles"));
    assert_eq!(on_disk_graph.nodes().len(), 500);
    assert_eq!(on_disk_graph.graph_hash(), in_memory_graph.graph_hash());
    for operation in WHOLE_GRAPH {
        let before = vault_document::body_reads();
        let from_disk = ask(&on_disk_graph, operation);
        let between = vault_document::body_reads();
        let from_memory = ask(&in_memory_graph, operation);
        assert_eq!(from_disk, from_memory, "{operation}");
        assert_eq!(
            between - before,
            vault_document::body_reads() - between,
            "{operation} reads as many bodies of either"
        );
    }
}
