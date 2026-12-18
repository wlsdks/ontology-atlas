//! Times the hex board on a generated graph, with its reply's bytes:
//! `cargo run --release -p map-layout --example view_timing -- <concepts> [runs]`. Prints the median
//! time of each part, the answer's whole time and its bytes.
#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    clippy::panic,
    reason = "a measuring tool: a bad argument should stop it"
)]

use std::hint::black_box;
use std::time::Instant;

use map_layout::concept_graph::{ConceptGraph, ConceptKind, Relation};
use map_layout::hex::{lay_out_board, Lattice};
use map_layout::wire::{answer_hex, HexSettings};

struct Generated {
    ids: Vec<String>,
    kinds: Vec<ConceptKind>,
    relations: Vec<(usize, usize, Relation)>,
}

/// One project, `√n / 3` domains and 15 % capabilities; element `i` sits in capability `i²·C / E²`,
/// so few hold many, and one element in twenty sits nowhere.
fn generated(concepts: usize) -> Generated {
    let domains = ((concepts as f64).sqrt() / 3.0).round() as usize;
    let capabilities = (concepts as f64 * 0.15).round() as usize;
    let elements = concepts - 1 - domains - capabilities;
    let mut graph = Generated {
        ids: vec!["project".to_string()],
        kinds: vec![ConceptKind::Project],
        relations: Vec::new(),
    };
    for (name, kind, count) in [
        ("domain", ConceptKind::Domain, domains),
        ("capability", ConceptKind::Capability, capabilities),
        ("element", ConceptKind::Element, elements),
    ] {
        for i in 0..count {
            graph.ids.push(format!("{name}:{i:05}"));
            graph.kinds.push(kind);
        }
    }
    let (domain, capability) = (|i: usize| 1 + i, |i: usize| 1 + domains + i);
    let element = |i: usize| 1 + domains + capabilities + i;
    let relations = &mut graph.relations;
    relations.extend((0..domains).map(|i| (0, domain(i), Relation::Contains)));
    for i in 0..capabilities {
        relations.push((domain(i % domains), capability(i), Relation::Contains));
        relations.push((
            capability(i),
            capability((i * 7 + 3) % capabilities),
            Relation::DependsOn,
        ));
    }
    for i in 0..elements {
        if i % 20 != 0 {
            let holder = i * i * capabilities / (elements * elements);
            relations.push((capability(holder), element(i), Relation::Contains));
        }
        if i % 3 == 0 {
            relations.push((
                element(i),
                element((i * 13 + 5) % elements),
                Relation::DependsOn,
            ));
        }
    }
    graph
}

fn median<T>(runs: usize, mut work: impl FnMut() -> T) -> (f64, T) {
    let mut times = Vec::with_capacity(runs);
    let mut last = None;
    for _ in 0..runs {
        let started = Instant::now();
        last = Some(black_box(work()));
        times.push(started.elapsed().as_secs_f64() * 1000.0);
    }
    times.sort_by(f64::total_cmp);
    (times[runs / 2], last.unwrap())
}

fn main() {
    let mut args = std::env::args()
        .skip(1)
        .map(|arg| arg.parse::<usize>().unwrap());
    let concepts = args.next().expect("how many concepts");
    let runs = args.next().unwrap_or(15);
    let never = || false;
    let source = generated(concepts);
    let read = || {
        let id = |i: &usize| source.ids[*i].as_str();
        let concepts = source
            .ids
            .iter()
            .map(String::as_str)
            .zip(source.kinds.iter().copied());
        ConceptGraph::new(
            concepts,
            source.relations.iter().map(|(a, b, r)| (id(a), id(b), *r)),
        )
    };
    let (graph_ms, graph) = median(runs, read);
    let (board_ms, board) = median(runs, || lay_out_board(&graph, None, 1.6, &never).unwrap());
    let (lattice_ms, lattice) = median(runs, || Lattice::of(&board.tiles));
    println!(
        "{concepts} concepts, {} relations: graph {graph_ms:.2} ms",
        source.relations.len()
    );
    println!(
        "  hex: board {board_ms:.2} ms ({} tiles), lattice {lattice_ms:.2} ms ({} nodes, {} edges)",
        board.tiles.len(),
        lattice.nodes.len(),
        lattice.edges.len()
    );
    let settings = HexSettings {
        aspect: 1.6,
        kept: None,
    };
    let (ms, reply) = median(runs, || {
        answer_hex(1, &graph, &settings, &source.ids, &never).unwrap()
    });
    println!("  hex answer {ms:.2} ms: {} bytes answered", reply.len());
}
