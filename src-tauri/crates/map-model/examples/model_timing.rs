//! What the map's model costs, for the rows `tools/write-goldens.mjs --time=<n> --rows=<folder>`
//! wrote while it timed the TypeScript on them:
//!   cargo run --release -p map-model --example model_timing -- <folder>/rows-2000.json
//! "From nothing" reads the whole folder; the three saves each change one file's rows and make the
//! model again, the state put back between two runs.
#![allow(
    clippy::disallowed_methods,
    clippy::indexing_slicing,
    reason = "a measurement a maintainer runs by hand on its own rows"
)]

use std::sync::Arc;
use std::time::{Duration, Instant};

use map_model::{Concept, ConceptKind, GraphChange, MapGraph, Relation, RelationType, Splice};
use serde::Deserialize;

const RUNS: usize = 41;

#[derive(Deserialize)]
struct Rows {
    concepts: Vec<(String, String, ConceptKind)>,
    relations: Vec<(String, String, RelationType)>,
}

fn median(mut took: Vec<Duration>) -> String {
    took.sort_unstable();
    format!("{:.3} ms", took[took.len() / 2].as_secs_f64() * 1000.0)
}

fn one<Row>(position: usize, row: Row) -> Vec<Splice<Row>> {
    vec![Splice {
        position,
        removed: 1,
        rows: vec![row],
    }]
}

/// Applies `change` and then `back`, and times the first with the model after it.
fn time(graph: &mut MapGraph, change: &GraphChange, back: &GraphChange) -> (String, String) {
    let (mut applied, mut modelled) = (Vec::new(), Vec::new());
    for _ in 0..RUNS {
        let next = change.clone();
        let from = Instant::now();
        graph.apply(next);
        applied.push(from.elapsed());
        let model = std::hint::black_box(graph.model());
        modelled.push(from.elapsed());
        drop(model);
        graph.apply(back.clone());
    }
    (median(applied), median(modelled))
}

fn main() {
    for file in std::env::args().skip(1) {
        let text = std::fs::read(&file).expect("the rows file is readable");
        let rows: Rows = serde_json::from_slice(&text).expect("the rows file holds rows");
        let concepts: Vec<Concept> = rows
            .concepts
            .into_iter()
            .map(|(id, name, kind)| Concept {
                id: id.into(),
                name: name.into(),
                kind,
            })
            .collect();
        let relations: Vec<Relation> = rows
            .relations
            .into_iter()
            .map(|(from, to, relation_type)| Relation {
                from: from.into(),
                to: to.into(),
                relation_type,
            })
            .collect();
        println!(
            "{file}: {} rows, {} relations",
            concepts.len(),
            relations.len()
        );
        let (mut built, mut modelled) = (Vec::new(), Vec::new());
        for _ in 0..RUNS {
            let (concepts, relations) = (concepts.clone(), relations.clone());
            let from = Instant::now();
            let graph = MapGraph::new(concepts, relations);
            built.push(from.elapsed());
            std::hint::black_box(graph.model());
            modelled.push(from.elapsed());
        }
        println!(
            "  from nothing: graph {}, with its model {}",
            median(built),
            median(modelled)
        );

        let mut graph = MapGraph::new(concepts.clone(), relations.clone());
        let place = |kind| {
            concepts
                .iter()
                .position(|concept| concept.kind == kind)
                .expect("the rows hold every kind")
        };
        let renamed = |at: usize| GraphChange {
            concepts: one(
                at,
                Concept {
                    name: "Another name".into(),
                    ..concepts[at].clone()
                },
            ),
            relations: Vec::new(),
        };
        let back = |at: usize| GraphChange {
            concepts: one(at, concepts[at].clone()),
            relations: Vec::new(),
        };
        let needs = relations
            .iter()
            .position(|relation| relation.relation_type == RelationType::DependsOn)
            .expect("the rows hold a dependency");
        let depend = |to: Arc<str>| GraphChange {
            concepts: Vec::new(),
            relations: one(
                needs,
                Relation {
                    to,
                    ..relations[needs].clone()
                },
            ),
        };
        let element = place(ConceptKind::Element);
        let domain = place(ConceptKind::Domain);
        let saves = [
            ("a new title", renamed(element), back(element)),
            (
                "a new dependency",
                depend(concepts[domain].id.clone()),
                depend(relations[needs].to.clone()),
            ),
            ("a domain's new title", renamed(domain), back(domain)),
        ];
        for (name, change, back) in &saves {
            let (applied, with_model) = time(&mut graph, change, back);
            println!("  {name}: change {applied}, with the model {with_model}");
        }
    }
}
