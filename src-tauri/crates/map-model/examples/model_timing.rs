//! What the map's model costs on a made folder of that many concepts: one domain for 400 concepts,
//! a capability for every four elements, two dependencies a capability and one relation in six:
//!   cargo run --release -p map-model --example model_timing -- 2000 20000
//! "From nothing" reads the whole folder; the three saves each change one file's rows and make the
//! model again, the state put back between two runs. The last line is a folder of 1,000 projects of
//! two domains with about 20,000 flows among them.
#![allow(
    clippy::disallowed_methods,
    clippy::indexing_slicing,
    reason = "a measurement a maintainer runs by hand on rows it makes"
)]

use std::sync::Arc;
use std::time::{Duration, Instant};

use map_model::{Concept, ConceptKind, GraphChange, MapGraph, Relation, RelationType, Splice};

const RUNS: usize = 41;

/// The folder's rows, drawn by place so every run times the same one.
fn rows(total: usize) -> (Vec<Concept>, Vec<Relation>) {
    let domains = (total / 400).max(2);
    let capabilities = (total - domains) / 5;
    let elements = total - domains - capabilities;
    let of = |kind, name: &str, count: usize| {
        (0..count)
            .map(|k| Concept {
                id: format!("{name}s/{name}-{k:05}").into(),
                name: format!("{name} {k}").into(),
                kind,
            })
            .collect::<Vec<_>>()
    };
    let concepts = [
        of(ConceptKind::Element, "element", elements),
        of(ConceptKind::Domain, "domain", domains),
        of(ConceptKind::Capability, "capability", capabilities),
    ]
    .concat();
    let (domain, capability) = (elements, elements + domains);
    let relate = |from: usize, to: usize, relation_type| Relation {
        from: concepts[from].id.clone(),
        to: concepts[to].id.clone(),
        relation_type,
    };
    let mut relations = Vec::new();
    for k in 0..capabilities {
        relations.push(relate(
            domain + k % domains,
            capability + k,
            RelationType::Contains,
        ));
        for step in [1, 7 + k % 90] {
            let to = (k + step) % capabilities;
            relations.push(relate(
                capability + k,
                capability + to,
                RelationType::DependsOn,
            ));
        }
        if k % 6 == 0 {
            let to = (k + 3) % capabilities;
            relations.push(relate(
                capability + k,
                capability + to,
                RelationType::RelatedTo,
            ));
        }
    }
    for k in 0..elements {
        relations.push(relate(
            capability + k % capabilities,
            k,
            RelationType::Contains,
        ));
    }
    (concepts, relations)
}

/// 1,000 projects of two domains, each domain needing the ten that follow it in steps of 7.
fn many_projects() -> (Vec<Concept>, Vec<Relation>) {
    const DOMAINS: usize = 2000;
    let concept = |id: String, kind| Concept {
        name: id.as_str().into(),
        id: id.into(),
        kind,
    };
    let concepts = (0..DOMAINS / 2)
        .map(|k| concept(format!("projects/{k:05}"), ConceptKind::Project))
        .chain((0..DOMAINS).map(|k| concept(format!("domains/{k:05}"), ConceptKind::Domain)))
        .chain((0..DOMAINS).map(|k| concept(format!("abilities/{k:05}"), ConceptKind::Capability)))
        .collect();
    let relate = |from: String, to: String, relation_type| Relation {
        from: from.into(),
        to: to.into(),
        relation_type,
    };
    let mut relations = Vec::new();
    for k in 0..DOMAINS {
        let (domain, ability) = (format!("domains/{k:05}"), format!("abilities/{k:05}"));
        let project = format!("projects/{:05}", k / 2);
        relations.push(relate(project, domain.clone(), RelationType::Contains));
        relations.push(relate(domain, ability.clone(), RelationType::Contains));
        for step in 0..10 {
            let to = format!("abilities/{:05}", (k + 1 + 7 * step) % DOMAINS);
            relations.push(relate(ability.clone(), to, RelationType::DependsOn));
        }
    }
    (concepts, relations)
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
    for total in std::env::args().skip(1) {
        let total: usize = total.parse().expect("a number of concepts");
        let (concepts, relations) = rows(total);
        println!("{total} concepts, {} relations", relations.len());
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
    let (concepts, relations) = many_projects();
    let graph = MapGraph::new(concepts, relations);
    let modelled = (0..RUNS).map(|_| {
        let from = Instant::now();
        std::hint::black_box(graph.model());
        from.elapsed()
    });
    println!("1000 projects: the model {}", median(modelled.collect()));
}
