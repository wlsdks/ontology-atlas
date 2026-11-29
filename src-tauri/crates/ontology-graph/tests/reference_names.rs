//! A reference names one node, whichever reader reads it: the compiled graph's edges and the
//! names a query is given resolve as validation, backlinks and the vault's own index do.

mod support;

use ontology_graph::compile;
use support::{node, plant};
use vault_document::ReferenceIndex;

#[test]
fn a_reference_names_the_same_node_in_the_graph_and_in_the_vault() {
    let planted = plant(&[
        (
            "first.md".to_string(),
            node(1, "project", "domains:\n  - domains/first\n"),
        ),
        ("domains/first.md".to_string(), node(2, "domain", "")),
        (
            "capabilities/auth/session.md".to_string(),
            node(3, "capability", "domain: first\n"),
        ),
        (
            "capabilities/login.md".to_string(),
            node(
                4,
                "capability",
                "dependencies:\n  - auth/session\n  - first\n",
            ),
        ),
    ]);
    let graph = compile(&planted.documents).expect("compiles");
    let vault = ReferenceIndex::new(&planted.documents);

    // `first` is the project's slug and the domain's last segment: the slug answers first, in
    // the graph as in the vault, so it is no ambiguous alias of the graph.
    for reference in [
        "first",
        "domains/first",
        "auth/session",
        "session",
        " first ",
    ] {
        let in_graph = graph
            .resolve_name(reference)
            .map(|node| graph.node(node).slug());
        assert_eq!(in_graph, vault.resolve(reference), "{reference:?}");
    }
    assert_eq!(
        graph
            .resolve_name("first")
            .map(|node| graph.node(node).slug()),
        Some("first")
    );
    assert!(
        graph
            .issues()
            .iter()
            .all(|issue| issue.code() != "ambiguous-alias"),
        "no ambiguous alias"
    );

    // The edges of `capabilities/login` reach the nodes the vault's index names.
    let login = graph.node_by_slug("capabilities/login").expect("a node");
    let targets: Vec<&str> = graph
        .outgoing(login)
        .iter()
        .map(|edge| graph.edge(*edge))
        .map(|edge| edge.to().map_or("unresolved", |to| graph.node(to).slug()))
        .collect();
    assert_eq!(targets, ["capabilities/auth/session", "first"]);
}
