//! An edge's `id` is written straight into its JSON; the text must be the one `id()` builds,
//! escaped as any other string, whatever its references hold.

mod support;

use ontology_graph::compile;
use support::{node, plant};

#[test]
fn an_edges_written_id_is_its_id_text_escaped() {
    let planted = plant(&[(
        "capabilities/a.md".to_string(),
        node(
            1,
            "capability",
            "depends_on: [\"quote\\\" back\\\\slash\", \"tab\\there\", \"bell\\u0007 \\u2028 é 지도\", \"</script>\"]\n",
        ),
    )]);
    let graph = compile(&planted.documents).expect("compiles");
    assert_eq!(graph.edge_ids().count(), 4);
    for id in graph.edge_ids() {
        let edge = graph.edge_view(id);
        let written = answer_format::json::to_string(&edge).expect("writes");
        let id_text = answer_format::json::to_string(&edge.id()).expect("writes");
        assert!(
            written.starts_with(&format!("{{\"id\":{id_text},")),
            "{written}"
        );
    }
}
