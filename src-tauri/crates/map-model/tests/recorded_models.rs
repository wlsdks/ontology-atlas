//! The models the WebView's TypeScript made, held to the ones this crate makes.
//! `tools/write-goldens.mjs` wrote both files under `tests/goldens/` from that TypeScript.

mod support;

use map_model::{ConceptKind, GraphChange, SampleNode, sample_graph};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use support::{ConceptRow, RelationRow, concepts, edited, graph, recorded, relations, splices};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordedGraph {
    name: String,
    concepts: Vec<ConceptRow>,
    relations: Vec<RelationRow>,
    summaries: Option<Vec<Option<String>>>,
    model: Value,
    partners: Value,
    previous: Vec<String>,
    order_after: Vec<String>,
    sample: Option<Value>,
}

#[derive(Deserialize)]
struct RecordedEdits {
    concepts: Vec<ConceptRow>,
    relations: Vec<RelationRow>,
    edits: Vec<RecordedEdit>,
}

#[derive(Deserialize)]
struct RecordedEdit {
    concepts: Vec<(usize, usize, Vec<ConceptRow>)>,
    relations: Vec<(usize, usize, Vec<RelationRow>)>,
    digest: String,
}

fn recorded_graphs() -> Vec<RecordedGraph> {
    let graphs: Vec<RecordedGraph> = recorded(include_bytes!("goldens/models.json.gz"));
    assert!(
        graphs.len() >= 59,
        "only {} graphs are recorded",
        graphs.len()
    );
    graphs
}

/// The first row that differs, so a failure does not print two whole models.
fn difference(made: &Value, recorded: &Value) -> Option<String> {
    if let (Value::Object(lists), Value::Object(of)) = (made, recorded)
        && lists.keys().eq(of.keys())
    {
        return of.iter().find_map(|(list, recorded)| {
            Some(format!("{list}{}", difference(&lists[list], recorded)?))
        });
    }
    if let (Value::Array(rows), Value::Array(of)) = (made, recorded)
        && rows != of
    {
        let at = rows
            .iter()
            .zip(of)
            .take_while(|(one, other)| one == other)
            .count();
        return Some(format!(
            "[{at}] is {:?}, recorded {:?}",
            rows.get(at),
            of.get(at)
        ));
    }
    (made != recorded).then(|| format!(" is {made}, recorded {recorded}"))
}

fn assert_same(name: &str, made: &Value, recorded: &Value) {
    assert_eq!(difference(made, recorded), None, "{name}");
}

#[test]
fn each_model_is_the_recorded_one() {
    for recorded in recorded_graphs() {
        let graph = graph(&recorded.concepts, &recorded.relations);
        let model = graph.model();
        assert_same(&recorded.name, &json!(model), &recorded.model);
        let partners: Vec<_> = model
            .domains
            .iter()
            .map(|domain| model.partners(domain.id))
            .collect();
        assert_eq!(
            json!(partners),
            recorded.partners,
            "{}: partners",
            recorded.name
        );
    }
}

#[test]
fn an_order_a_map_already_showed_is_kept_as_recorded() {
    for recorded in recorded_graphs() {
        let previous: Vec<&str> = recorded.previous.iter().map(String::as_str).collect();
        let graph = graph(&recorded.concepts, &recorded.relations);
        assert_eq!(
            graph.domain_order_after(&previous),
            recorded.order_after,
            "{}",
            recorded.name
        );
    }
}

#[test]
fn each_sample_graph_is_the_recorded_one() {
    let mut compared = 0;
    for recorded in recorded_graphs() {
        let (Some(summaries), Some(mut sample)) = (recorded.summaries, recorded.sample) else {
            continue;
        };
        // The recorded rows also name the note that states each relation, which the page never read.
        for relation in sample["relations"].as_array_mut().into_iter().flatten() {
            relation.as_array_mut().and_then(Vec::pop);
        }
        let nodes: Vec<SampleNode> = concepts(&recorded.concepts)
            .into_iter()
            .zip(summaries)
            .map(|(concept, summary)| SampleNode { concept, summary })
            .collect();
        let stated = relations(&recorded.relations);
        let mut made = json!(sample_graph(&nodes, &stated));
        // The recorded concepts leave out what is empty.
        for concept in made["concepts"].as_array_mut().into_iter().flatten() {
            if let Some(concept) = concept.as_object_mut() {
                concept.retain(|_, value| {
                    !matches!(value, Value::Null | Value::Bool(false)) && *value != json!([])
                });
            }
        }
        assert_same(&recorded.name, &made, &sample);
        compared += 1;
    }
    assert!(compared >= 58, "only {compared} sample graphs are recorded");
}

/// 200 saves, each held to the folder read again from nothing and to the TypeScript's model.
#[test]
fn a_changed_graph_is_the_one_read_again() {
    let RecordedEdits {
        concepts: mut concept_rows,
        relations: mut relation_rows,
        edits,
    } = recorded(include_bytes!("goldens/edits.json.gz"));
    assert_eq!(edits.len(), 200);
    let mut held = graph(&concept_rows, &relation_rows);
    for (at, edit) in edits.iter().enumerate() {
        held.apply(GraphChange {
            concepts: splices(&edit.concepts, concepts),
            relations: splices(&edit.relations, relations),
        });
        concept_rows = edited(&concept_rows, &edit.concepts);
        relation_rows = edited(&relation_rows, &edit.relations);
        let again = graph(&concept_rows, &relation_rows);
        assert_same(
            &format!("edit {at}"),
            &json!(held.model()),
            &json!(again.model()),
        );
        let text = serde_json::to_string(&held.model()).unwrap();
        let digest: String = Sha256::digest(&text)
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        assert_eq!(digest, edit.digest, "edit {at} is not the recorded model");
    }
}

/// Every concept taken out and put back, in one change and one at a time.
#[test]
fn a_folder_emptied_and_filled_again_is_the_same() {
    for recorded in recorded_graphs()
        .into_iter()
        .filter(|recorded| recorded.concepts.len() < 300)
    {
        let whole = graph(&recorded.concepts, &recorded.relations);
        let mut held = graph(&recorded.concepts, &recorded.relations);
        held.apply(GraphChange {
            concepts: splices(&[(0, recorded.concepts.len(), Vec::new())], concepts),
            relations: Vec::new(),
        });
        assert!(held.model().domains.is_empty(), "{}", recorded.name);
        for (at, row) in recorded.concepts.iter().enumerate() {
            held.apply(GraphChange {
                concepts: splices(&[(at, 0, vec![row.clone()])], concepts),
                relations: Vec::new(),
            });
        }
        assert_same(&recorded.name, &json!(held.model()), &json!(whole.model()));
    }
}

/// Above nine domains their names take part in the search for an order, so a new name asks again.
#[test]
fn a_domain_with_a_new_name_is_ordered_again() {
    let mut moved = 0;
    for recorded in recorded_graphs() {
        let mut held = graph(&recorded.concepts, &recorded.relations);
        let before = json!(held.model().order);
        let mut renamed = recorded.concepts.clone();
        for (at, (id, name, kind)) in renamed.iter_mut().enumerate() {
            if *kind != ConceptKind::Domain {
                continue;
            }
            *name = id.chars().rev().collect();
            held.apply(GraphChange {
                concepts: splices(
                    &[(at, 1, vec![(id.clone(), name.clone(), *kind)])],
                    concepts,
                ),
                relations: Vec::new(),
            });
        }
        let again = graph(&renamed, &recorded.relations);
        assert_same(&recorded.name, &json!(held.model()), &json!(again.model()));
        moved += usize::from(json!(held.model().order) != before);
    }
    assert!(moved > 0, "no recorded graph is ordered by its names");
}
