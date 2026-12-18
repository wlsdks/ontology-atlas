//! Reads the recorded graphs: rows as `[id, name, kind]` and `[from, to, type]`.

#![allow(dead_code, reason = "each test file reads part of what was recorded")]

use std::io::Read;

use map_model::{Concept, ConceptKind, MapGraph, Relation, RelationType, Splice};
use serde::de::DeserializeOwned;

pub type ConceptRow = (String, String, ConceptKind);
pub type RelationRow = (String, String, RelationType);

/// The JSON inside a recorded file.
pub fn recorded<T: DeserializeOwned>(gzipped: &[u8]) -> T {
    let mut text = String::new();
    flate2::read::GzDecoder::new(gzipped)
        .read_to_string(&mut text)
        .expect("a recorded file is gzipped text");
    serde_json::from_str(&text).expect("a recorded file is JSON of this shape")
}

pub fn concepts(rows: &[ConceptRow]) -> Vec<Concept> {
    let concept = |(id, name, kind): &ConceptRow| Concept {
        id: id.as_str().into(),
        name: name.as_str().into(),
        kind: *kind,
    };
    rows.iter().map(concept).collect()
}

pub fn relations(rows: &[RelationRow]) -> Vec<Relation> {
    let relation = |(from, to, relation_type): &RelationRow| Relation {
        from: from.as_str().into(),
        to: to.as_str().into(),
        relation_type: *relation_type,
    };
    rows.iter().map(relation).collect()
}

pub fn graph(concept_rows: &[ConceptRow], relation_rows: &[RelationRow]) -> MapGraph {
    MapGraph::new(concepts(concept_rows), relations(relation_rows))
}

/// Recorded splices, `[position, removed, rows]`, as the crate takes them.
pub fn splices<Row, Item>(
    recorded: &[(usize, usize, Vec<Row>)],
    items: impl Fn(&[Row]) -> Vec<Item>,
) -> Vec<Splice<Item>> {
    let splice = |(position, removed, rows): &(usize, usize, Vec<Row>)| Splice {
        position: *position,
        removed: *removed,
        rows: items(rows),
    };
    recorded.iter().map(splice).collect()
}

/// `rows` after recorded splices.
pub fn edited<Row: Clone>(rows: &[Row], splices: &[(usize, usize, Vec<Row>)]) -> Vec<Row> {
    let mut result = rows.to_vec();
    // From the last one back, every position is still the list's own.
    for (position, removed, added) in splices.iter().rev() {
        result.splice(*position..position + removed, added.iter().cloned());
    }
    result
}
