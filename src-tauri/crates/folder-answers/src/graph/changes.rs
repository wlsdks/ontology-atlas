//! What changed in the page's graph since the baseline the page keeps in its own storage. Rust
//! makes the baseline and compares it, and keeps neither.
//!
//! The form is the one the page has stored since its second version, so a baseline a person marked
//! before this was Rust's still compares: a concept's signature is `cyrb53` over UTF-16 units of
//! its kind, title, summary and sorted outgoing relations.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use folder_views::RelationKind;
use open_folder::{ConceptRow, RelationRow};
use serde::{Deserialize, Serialize};
#[cfg(feature = "typescript")]
use ts_rs::TS;

use super::places::{Step, Steps, places_of};
use super::reach::relation_name;
use crate::FolderRows;

/// Joins the fields of a signature and of a relation in the first form; no id, title or relation
/// name holds it.
const SEPARATOR: char = '\u{1}';

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "ask", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum ChangesQuestion {
    /// The baseline of the graph as it is now, named with the time the page gives it.
    Mark { taken_at: f64 },
    /// What changed since `baseline`.
    Compare { baseline: ChangeBaseline },
    /// A baseline stored in the first form, in the form of now.
    Renew { first: FirstChangeBaseline },
}

/// The answer to the question of the same `ask`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(tag = "ask", rename_all = "camelCase")]
pub enum ChangesAnswer {
    Mark { baseline: ChangeBaseline },
    Compare { changes: GraphChanges },
    Renew { baseline: ChangeBaseline },
}

/// A graph as the page stores it: each text once, and the rest by place.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct ChangeBaseline {
    /// 2, the form written here.
    pub v: u8,
    pub taken_at: f64,
    /// The concepts, then every other id a relation names.
    pub ids: Vec<Arc<str>>,
    /// The signature of each concept.
    #[cfg_attr(feature = "typescript", ts(type = "number[]"))]
    pub sigs: Vec<u64>,
    pub kinds: Vec<Arc<str>>,
    /// Each concept's place in `kinds`, -1 when it had none.
    pub kind_of: Vec<i32>,
    /// The names of the relations.
    pub types: Vec<Arc<str>>,
    /// Three places for each relation: from and to in `ids`, and the name in `types`.
    pub edges: Vec<u32>,
}

/// The form stored before: signatures unhashed and relations as one text.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct FirstChangeBaseline {
    pub taken_at: f64,
    pub node_sigs: Vec<(String, String)>,
    pub node_kinds: Vec<(String, String)>,
    pub edge_keys: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct GraphChanges {
    pub total: usize,
    pub added_concepts: usize,
    pub changed_concepts: usize,
    pub removed_concepts: usize,
    pub added_relations: usize,
    pub removed_relations: usize,
    /// The ids of the concepts added, then of those changed.
    pub touched: Vec<Arc<str>>,
}

/// O(concepts and relations), and the sort of each concept's own relations.
pub fn changes(folder: &FolderRows, question: ChangesQuestion) -> ChangesAnswer {
    let (concepts, relations) = (folder.concepts(), folder.relations());
    match question {
        ChangesQuestion::Mark { taken_at } => ChangesAnswer::Mark {
            baseline: baseline_of(concepts, relations, taken_at),
        },
        ChangesQuestion::Compare { baseline } => ChangesAnswer::Compare {
            changes: compared(&baseline, concepts, relations),
        },
        ChangesQuestion::Renew { first } => ChangesAnswer::Renew {
            baseline: renewed(&first),
        },
    }
}

/// `cyrb53` with seed 0, over UTF-16 units: an edit is missed only when a concept's two signatures
/// collide, about once in 2^53.
struct Cyrb53 {
    first: u32,
    second: u32,
}

impl Cyrb53 {
    const fn new() -> Self {
        Self {
            first: 0xdead_beef,
            second: 0x41c6_ce57,
        }
    }

    fn write(&mut self, text: &str) {
        for unit in text.encode_utf16() {
            self.first = (self.first ^ u32::from(unit)).wrapping_mul(2_654_435_761);
            self.second = (self.second ^ u32::from(unit)).wrapping_mul(1_597_334_677);
        }
    }

    fn write_separator(&mut self) {
        self.write(SEPARATOR.encode_utf8(&mut [0; 4]));
    }

    fn finish(self) -> u64 {
        let Self {
            mut first,
            mut second,
        } = self;
        first = (first ^ (first >> 16)).wrapping_mul(2_246_822_507);
        first ^= (second ^ (second >> 13)).wrapping_mul(3_266_489_909);
        second = (second ^ (second >> 16)).wrapping_mul(2_246_822_507);
        second ^= (first ^ (first >> 13)).wrapping_mul(3_266_489_909);
        (u64::from(second & 0x1f_ffff) << 32) | u64::from(first)
    }
}

fn hashed(text: &str) -> u64 {
    let mut hash = Cyrb53::new();
    hash.write(text);
    hash.finish()
}

fn units<'a>(parts: &[&'a str; 3]) -> impl Iterator<Item = u16> + use<'a> {
    parts.map(str::encode_utf16).into_iter().flatten()
}

/// The signature of each concept, in their order. `own` holds each concept's relations.
fn signatures(
    concepts: &[Arc<ConceptRow>],
    relations: &[Arc<RelationRow>],
    own: &Steps,
) -> Vec<u64> {
    concepts
        .iter()
        .zip(0..)
        .map(|(concept, place)| {
            let mut hash = Cyrb53::new();
            for field in [
                &*concept.kind,
                &*concept.title,
                concept.summary.as_deref().unwrap_or_default(),
            ] {
                hash.write(field);
                hash.write_separator();
            }
            // `<to>:<name>`, sorted as whole texts: an id may be the start of another.
            let mut written: Vec<[&str; 3]> = own
                .from(place)
                .iter()
                .filter_map(|step| relations.get(step.relation as usize))
                .map(|relation| [&*relation.to, ":", relation_name(relation.relation_type)])
                .collect();
            written.sort_by(|left, right| units(left).cmp(units(right)));
            for (number, relation) in written.iter().enumerate() {
                if number > 0 {
                    hash.write(",");
                }
                for part in relation {
                    hash.write(part);
                }
            }
            hash.finish()
        })
        .collect()
}

/// Each concept's relations, one to itself included. O(relations).
fn own_relations(
    concepts: &[Arc<ConceptRow>],
    relations: &[Arc<RelationRow>],
) -> (Vec<RelationPlaces>, Steps) {
    let places = places_of(concepts);
    let mut ends = Vec::with_capacity(relations.len());
    let mut pairs = Vec::with_capacity(relations.len());
    for (row, relation) in relations.iter().zip(0..) {
        let (Some(&from), Some(&to)) = (places.get(&*row.from), places.get(&*row.to)) else {
            continue;
        };
        ends.push((from, to, relation_name(row.relation_type)));
        pairs.push((from, Step { to, relation }));
    }
    let own = Steps::of(concepts.len(), &pairs);
    (ends, own)
}

/// A list of texts, each held once, and the place of each.
#[derive(Default)]
struct Table {
    texts: Vec<Arc<str>>,
    places: HashMap<Arc<str>, u32>,
}

impl Table {
    fn place(&mut self, text: &Arc<str>) -> u32 {
        if let Some(&place) = self.places.get(text) {
            return place;
        }
        let place = u32::try_from(self.texts.len()).unwrap_or(u32::MAX);
        self.texts.push(Arc::clone(text));
        self.places.insert(Arc::clone(text), place);
        place
    }
}

fn kind_place(kinds: &mut Table, kind: &Arc<str>) -> i32 {
    i32::try_from(kinds.place(kind)).unwrap_or(-1)
}

fn baseline_of(
    concepts: &[Arc<ConceptRow>],
    relations: &[Arc<RelationRow>],
    taken_at: f64,
) -> ChangeBaseline {
    let (mut ids, mut kinds, mut types) = (Table::default(), Table::default(), Table::default());
    let mut kind_of = Vec::with_capacity(concepts.len());
    for concept in concepts {
        ids.place(&concept.id);
        kind_of.push(kind_place(&mut kinds, &concept.kind));
    }
    let mut edges = Vec::with_capacity(relations.len() * 3);
    for relation in relations {
        let name = relation_name(relation.relation_type).into();
        edges.extend([
            ids.place(&relation.from),
            ids.place(&relation.to),
            types.place(&name),
        ]);
    }
    ChangeBaseline {
        v: 2,
        taken_at,
        ids: ids.texts,
        sigs: signatures(concepts, relations, &own_relations(concepts, relations).1),
        kinds: kinds.texts,
        kind_of,
        types: types.texts,
        edges,
    }
}

fn renewed(first: &FirstChangeBaseline) -> ChangeBaseline {
    let (mut ids, mut kinds, mut types) = (Table::default(), Table::default(), Table::default());
    let kind_names: HashMap<&str, &str> = first
        .node_kinds
        .iter()
        .map(|(id, kind)| (id.as_str(), kind.as_str()))
        .collect();
    let (mut sigs, mut kind_of) = (Vec::new(), Vec::new());
    for (id, signature) in &first.node_sigs {
        // An id written twice keeps its first place and its last signature.
        let place = ids.place(&id.as_str().into()) as usize;
        let hash = hashed(signature);
        if let Some(held) = sigs.get_mut(place) {
            *held = hash;
            continue;
        }
        sigs.push(hash);
        kind_of.push(
            kind_names
                .get(id.as_str())
                .map_or(-1, |kind| kind_place(&mut kinds, &(*kind).into())),
        );
    }
    let mut edges = Vec::new();
    let mut seen = HashSet::new();
    for key in &first.edge_keys {
        let parts: Vec<&str> = key.split(SEPARATOR).collect();
        let [from, to, name] = parts[..] else {
            continue;
        };
        if seen.insert(key.as_str()) {
            edges.extend([
                ids.place(&from.into()),
                ids.place(&to.into()),
                types.place(&name.into()),
            ]);
        }
    }
    ChangeBaseline {
        v: 2,
        taken_at: first.taken_at,
        ids: ids.texts,
        sigs,
        kinds: kinds.texts,
        kind_of,
        types: types.texts,
        edges,
    }
}

/// A relation by the places of its ends among the concepts held, and its name.
type RelationPlaces = (u32, u32, &'static str);

fn compared(
    baseline: &ChangeBaseline,
    concepts: &[Arc<ConceptRow>],
    relations: &[Arc<RelationRow>],
) -> GraphChanges {
    let (mut now, own) = own_relations(concepts, relations);
    let before: HashMap<&str, usize> = baseline
        .ids
        .iter()
        .enumerate()
        .map(|(place, id)| (&**id, place))
        .collect();
    let (mut added, mut changed) = (Vec::new(), Vec::new());
    // Where each id of the baseline is among the concepts held.
    let mut held: Vec<Option<u32>> = vec![None; baseline.ids.len()];
    let signatures = signatures(concepts, relations, &own);
    for ((concept, signature), place) in concepts.iter().zip(signatures).zip(0..) {
        let then = before.get(&*concept.id).copied();
        if let Some(slot) = then.and_then(|then| held.get_mut(then)) {
            *slot = Some(place);
        }
        match then.and_then(|then| baseline.sigs.get(then)) {
            None => added.push(Arc::clone(&concept.id)),
            Some(&was) if was != signature => changed.push(Arc::clone(&concept.id)),
            Some(_) => {}
        }
    }
    let removed_concepts = held
        .iter()
        .take(baseline.sigs.len())
        .filter(|place| place.is_none())
        .count();

    let names: Vec<Option<&'static str>> = baseline
        .types
        .iter()
        .map(|name| RelationKind::of(name).map(RelationKind::name))
        .collect();
    let of = |place: u32| held.get(place as usize).copied().flatten();
    let written = baseline.edges.as_chunks::<3>().0;
    // One with an end or a name that is gone can be none of those held now.
    let mut kept: Vec<RelationPlaces> = written
        .iter()
        .filter_map(|&[from, to, name]| {
            let name = names.get(name as usize).copied().flatten()?;
            Some((of(from)?, of(to)?, name))
        })
        .collect();
    kept.sort_unstable();
    now.sort_unstable();
    now.dedup();
    let mut kept = kept.into_iter().peekable();
    let mut still = 0;
    for relation in &now {
        while kept.next_if(|was| was < relation).is_some() {}
        still += usize::from(kept.next_if_eq(relation).is_some());
    }
    let added_relations = now.len() - still;
    let removed_relations = written.len() - still;

    let (added_concepts, changed_concepts) = (added.len(), changed.len());
    added.append(&mut changed);
    GraphChanges {
        total: added_concepts
            + changed_concepts
            + removed_concepts
            + added_relations
            + removed_relations,
        added_concepts,
        changed_concepts,
        removed_concepts,
        added_relations,
        removed_relations,
        touched: added,
    }
}
