//! The models the WebView's TypeScript made, held to the ones this crate makes.
//! The writer of both files under `tests/goldens/`, `src-tauri/crates/map-model/tools/write-goldens.mjs`,
//! left with that TypeScript; it is in Git at 5cc9a19d70.

mod support;

use map_model::{ConceptKind, GraphChange, MapGraph, MapProject};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

use support::{
    ConceptRow, RelationRow, concepts, edited, graph, held_relations, recorded, run_between,
    splices,
};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecordedGraph {
    name: String,
    concepts: Vec<ConceptRow>,
    relations: Vec<RelationRow>,
    model: Value,
    partners: Value,
    previous: Vec<String>,
    order_after: Vec<String>,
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

/// A model as the TypeScript wrote one, which counted no capabilities apart from its list and knew
/// one project, the first by id. No recorded graph has a domain inside another, where the counts
/// differ.
fn as_recorded(graph: &MapGraph, concepts: &[ConceptRow]) -> String {
    const COUNT: &str = "\"capabilityCount\":";
    let mut model = graph.model();
    for domain in &model.domains {
        assert_eq!(domain.capability_count, domain.capabilities.len());
    }
    if let Some(first) = model
        .grounds
        .iter()
        .map(|ground| ground.project)
        .min_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()))
    {
        let row = concepts.iter().find(|row| row.0 == first);
        model.project = row.map(|row| MapProject {
            id: &row.0,
            name: &row.1,
        });
        model.order = graph.domain_order_after(&[]);
    }
    let text = serde_json::to_string(&model).expect("a model is JSON");
    let (text, _) = text
        .split_once(",\"grounds\":")
        .expect("the projects end a model");
    let text = format!("{text}}}");
    let mut parts = text.split(COUNT);
    let mut recorded = parts.next().unwrap_or_default().to_string();
    for part in parts {
        recorded.push_str(part.split_once(',').map_or(part, |(_, rest)| rest));
    }
    recorded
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
        let made: Value = serde_json::from_str(&as_recorded(&graph, &recorded.concepts)).unwrap();
        assert_same(&recorded.name, &made, &recorded.model);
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
        let before = held_relations(&concept_rows, &relation_rows);
        concept_rows = edited(&concept_rows, &edit.concepts);
        relation_rows = edited(&relation_rows, &edit.relations);
        held.apply(GraphChange {
            concepts: splices(&edit.concepts, concepts),
            relations: run_between(&before, &held_relations(&concept_rows, &relation_rows)),
        });
        let again = graph(&concept_rows, &relation_rows);
        assert_same(
            &format!("edit {at}"),
            &json!(held.model()),
            &json!(again.model()),
        );
        let digest: String = Sha256::digest(as_recorded(&held, &concept_rows))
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
