//! Concepts more than one step below a domain, and a change that moves all of them.

use map_model::{Concept, ConceptKind, GraphChange, MapGraph, Relation, RelationType, Splice};

fn concepts() -> Vec<Concept> {
    [
        ("shop", ConceptKind::Project),
        ("pay", ConceptKind::Domain),
        ("fees", ConceptKind::Domain),
        ("order", ConceptKind::Domain),
        ("refund", ConceptKind::Capability),
        ("partial", ConceptKind::Capability),
        ("ledger", ConceptKind::Element),
        ("row", ConceptKind::Element),
    ]
    .map(|(id, kind)| Concept {
        id: id.into(),
        name: id.into(),
        kind,
    })
    .to_vec()
}

fn relation(from: &str, to: &str, relation_type: RelationType) -> Relation {
    Relation {
        from: from.into(),
        to: to.into(),
        relation_type,
    }
}

/// `fees` is inside `pay`, and holds a capability in a capability and an element in an element.
fn relations(holder_of_refund: &str) -> Vec<Relation> {
    [
        (holder_of_refund, "refund"),
        ("shop", "pay"),
        ("shop", "order"),
        ("pay", "fees"),
        ("refund", "partial"),
        ("partial", "ledger"),
        ("ledger", "row"),
    ]
    .map(|(from, to)| relation(from, to, RelationType::Contains))
    .into_iter()
    .chain([relation("order", "row", RelationType::Lists)])
    .collect()
}

/// Each domain's capabilities and elements, counted through every step.
fn counts(graph: &MapGraph) -> Vec<(String, usize, usize)> {
    let model = graph.model();
    let count = model.domains.iter();
    count
        .map(|d| (d.id.to_string(), d.capability_count, d.element_count))
        .collect()
}

fn named(rows: [(&str, usize, usize); 3]) -> Vec<(String, usize, usize)> {
    rows.map(|(id, capabilities, elements)| (id.to_string(), capabilities, elements))
        .to_vec()
}

#[test]
fn a_domain_counts_every_level_below_it_and_no_concept_it_only_lists() {
    let graph = MapGraph::new(concepts(), relations("fees"));
    assert_eq!(
        counts(&graph),
        named([("fees", 2, 2), ("order", 0, 0), ("pay", 2, 2)])
    );
    let model = graph.model();
    let holds = |id: &str| {
        let capability = model.capabilities.iter().find(|c| c.id == id);
        capability.map(|c| (c.domain, c.elements.clone()))
    };
    assert_eq!(holds("refund"), Some(("fees", vec![])));
    assert_eq!(holds("partial"), Some(("fees", vec!["ledger", "row"])));
    assert_eq!(model.loose, Vec::<&str>::new());
}

#[test]
fn a_concept_that_moves_takes_everything_below_it_along() {
    let mut graph = MapGraph::new(concepts(), relations("fees"));
    for holder in ["order", "pay", "fees"] {
        graph.apply(GraphChange {
            concepts: Vec::new(),
            relations: vec![Splice {
                position: 0,
                removed: 1,
                rows: vec![relation(holder, "refund", RelationType::Contains)],
            }],
        });
        let again = MapGraph::new(concepts(), relations(holder));
        assert_eq!(graph.model(), again.model(), "{holder}");
    }
    let mut lost = concepts();
    lost.retain(|concept| &*concept.id != "refund");
    graph.apply(GraphChange {
        concepts: vec![Splice {
            position: 4,
            removed: 1,
            rows: Vec::new(),
        }],
        relations: Vec::new(),
    });
    assert_eq!(
        graph.model(),
        MapGraph::new(lost, relations("fees")).model()
    );
}
