//! Reads the recorded graphs: rows as `[id, name, kind]` and `[from, to, type]`.

#![allow(dead_code, reason = "each test file reads part of what was recorded")]

use std::collections::HashMap;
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

/// The relations with one holder for each concept, as a folder states them. The recorded models put
/// a capability in its first domain by id and an element in its first capability, else its first
/// domain; every other container only lists it.
pub fn held_relations(concept_rows: &[ConceptRow], relation_rows: &[RelationRow]) -> Vec<Relation> {
    let kinds: HashMap<&str, ConceptKind> = concept_rows
        .iter()
        .map(|(id, _, kind)| (id.as_str(), *kind))
        .collect();
    let kind = |id: &str| kinds.get(id).copied();
    let rank = |holder: &str, held: &str| match (kind(holder)?, kind(held)?) {
        (ConceptKind::Domain, ConceptKind::Capability) => Some(0),
        (ConceptKind::Capability, ConceptKind::Element) => Some(0),
        (ConceptKind::Domain, ConceptKind::Element) => Some(1),
        _ => None,
    };
    let utf16 = |id: &str| id.encode_utf16().collect::<Vec<u16>>();
    let mut first: HashMap<&str, (i32, Vec<u16>)> = HashMap::new();
    let contains = |row: &&RelationRow| row.2 == RelationType::Contains && row.0 != row.1;
    for (holder, held, _) in relation_rows.iter().filter(contains) {
        let Some(rank) = rank(holder, held) else {
            continue;
        };
        let claim = (rank, utf16(holder));
        let best = first.entry(held).or_insert_with(|| claim.clone());
        if claim < *best {
            *best = claim;
        }
    }
    let mut stated = relations(relation_rows);
    for relation in &mut stated {
        let holds = first
            .get(&*relation.to)
            .is_some_and(|(_, holder)| *holder == utf16(&relation.from));
        if relation.relation_type == RelationType::Contains && !holds {
            relation.relation_type = RelationType::Lists;
        }
    }
    stated
}

pub fn graph(concept_rows: &[ConceptRow], relation_rows: &[RelationRow]) -> MapGraph {
    MapGraph::new(
        concepts(concept_rows),
        held_relations(concept_rows, relation_rows),
    )
}

/// The one run of rows that tells `after` from `before`.
pub fn run_between<Row: Clone + PartialEq>(before: &[Row], after: &[Row]) -> Vec<Splice<Row>> {
    let same = |(one, other): &(&Row, &Row)| one == other;
    let head = before.iter().zip(after).take_while(same).count();
    let (_, before) = before.split_at(head);
    let (_, after) = after.split_at(head);
    let tail = (before.iter().rev())
        .zip(after.iter().rev())
        .take_while(same)
        .count();
    vec![Splice {
        position: head,
        removed: before.len() - tail,
        rows: after.split_at(after.len() - tail).0.to_vec(),
    }]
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
