//! Times the hex board and the tree on a generated graph, through the wire as the app asks:
//! `cargo run --release -p map-layout --example view_timing -- <concepts> [runs]`. Prints the median
//! time of each part, each answer's whole time, and the bytes of both messages.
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
use map_layout::tree::{lay_out_tree, TreeModel};
use map_layout::wire::{answer, View};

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

/// The request the WebView writes for the graph, the hex board's without a kept record.
fn request(graph: &Generated, view: View) -> Vec<u8> {
    let mut out = vec![view.tag()];
    let word = |out: &mut Vec<u8>, value: usize| out.extend((value as u32).to_le_bytes());
    word(&mut out, 1);
    word(&mut out, graph.ids.len());
    for id in &graph.ids {
        word(&mut out, id.len());
        out.extend(id.as_bytes());
    }
    word(&mut out, graph.kinds.len());
    for (i, kind) in graph.kinds.iter().enumerate() {
        word(&mut out, i);
        out.push(match kind {
            ConceptKind::Project => 0,
            ConceptKind::Domain => 1,
            ConceptKind::Capability => 2,
            ConceptKind::Element => 3,
        });
    }
    word(&mut out, graph.relations.len());
    for (from, to, relation) in &graph.relations {
        word(&mut out, *from);
        word(&mut out, *to);
        out.push(match relation {
            Relation::Contains => 0,
            Relation::BelongsTo => 1,
            Relation::DependsOn => 2,
        });
    }
    if view == View::Hex {
        out.extend(1.6_f64.to_le_bytes());
        out.push(0);
    }
    out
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
    let (model_ms, model) = median(runs, || TreeModel::of(&graph));
    let (tree_ms, _) = median(runs, || lay_out_tree(&model, &graph, &never).unwrap());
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
    println!(
        "  tree: model {model_ms:.2} ms, layout {tree_ms:.2} ms ({} nodes)",
        model.len()
    );
    for (name, view) in [("hex", View::Hex), ("tree", View::Tree)] {
        let body = request(&source, view);
        let (ms, reply) = median(runs, || answer(&body, 1, &never).unwrap());
        println!(
            "  {name} answer {ms:.2} ms: {} bytes asked, {} bytes answered",
            body.len(),
            reply.len()
        );
    }
}
