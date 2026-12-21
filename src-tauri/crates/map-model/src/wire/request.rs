//! The part every map request begins with; the format is stated in `wire/mod.rs`.

use std::collections::HashSet;
use std::sync::Arc;

use map_layout::wire::bytes::{Reader, Writer};
use map_layout::wire::{NONE, View, WireError};

use crate::graph::{Concept, ConceptKind, Relation, RelationType};
use crate::rows::MapRows;

const HELD: u8 = 0;
const CARRIED: u8 = 1;

/// The folder a request asks about, as the page that asks knows it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HeldGraph<'a> {
    pub open_id: u32,
    pub revision: u32,
    /// The language the screen is read in.
    pub language: &'a str,
}

/// Where a request's graph is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum GraphSource<'a> {
    Held(HeldGraph<'a>),
    Carried,
}

/// A request read as far as its view's own part.
pub(super) struct Asked<'a> {
    pub view: View,
    pub number: u32,
    /// Those of the scope, when the request has one.
    pub rows: MapRows,
    /// The concepts the map draws, then the ids the view's part names beside them.
    pub ids: Vec<String>,
    pub read: Reader<'a>,
}

/// The view, the number and where the graph is. O(1).
fn head<'a>(read: &mut Reader<'a>) -> Result<(View, u32, GraphSource<'a>), WireError> {
    let view =
        View::of(read.u8()?).ok_or_else(|| read.refuse("a view the format does not name"))?;
    let number = read.u32()?;
    let source = match read.u8()? {
        HELD => GraphSource::Held(HeldGraph {
            open_id: read.u32()?,
            revision: read.u32()?,
            language: read.text()?,
        }),
        CARRIED => GraphSource::Carried,
        _ => return Err(read.refuse("a graph the format does not name")),
    };
    Ok((view, number, source))
}

/// Where the graph of a request is, so a caller can read the held folder before it answers. O(1).
pub fn graph_source(body: &[u8]) -> Result<GraphSource<'_>, WireError> {
    Ok(head(&mut Reader::new(body))?.2)
}

impl<'a> Asked<'a> {
    /// Every count is checked against the bytes left and every place against the concepts before
    /// anything is allocated. O(bytes), and O(concepts + relations) of a held folder.
    pub fn read(body: &'a [u8], held: Option<MapRows>) -> Result<Self, WireError> {
        let mut read = Reader::new(body);
        let (view, number, source) = head(&mut read)?;
        let mut rows = match (source, held) {
            (GraphSource::Held(_), Some(rows)) => {
                if read.count(0)? != rows.concepts.len() {
                    return Err(read.refuse("the folder draws another number of concepts"));
                }
                rows
            }
            (GraphSource::Held(_), None) => return Err(read.refuse("no folder is held")),
            (GraphSource::Carried, _) => carried(&mut read)?,
        };
        let mut ids: Vec<String> = rows.concepts.iter().map(|c| c.id.to_string()).collect();
        if read.flag()? {
            let count = read.count(4)?;
            let mut scope = HashSet::with_capacity(count);
            for _ in 0..count {
                scope.insert(read.index(ids.len())?);
            }
            rows = rows.within(&scope);
        }
        if view != View::Model {
            for _ in 0..read.count(4)? {
                ids.push(read.string()?);
            }
            let distinct: HashSet<&str> = ids.iter().map(String::as_str).collect();
            if distinct.len() != ids.len() {
                return Err(read.refuse("an id is named twice"));
            }
            read.allow_copies_of(&ids);
        }
        Ok(Self {
            view,
            number,
            rows,
            ids,
            read,
        })
    }
}

fn carried(read: &mut Reader<'_>) -> Result<MapRows, WireError> {
    let count = read.count(4 + 4 + 1)?;
    let mut concepts = Vec::with_capacity(count);
    for _ in 0..count {
        concepts.push(Concept {
            id: Arc::from(read.text()?),
            name: Arc::from(read.text()?),
            kind: match read.u8()? {
                0 => ConceptKind::Project,
                1 => ConceptKind::Domain,
                2 => ConceptKind::Capability,
                3 => ConceptKind::Element,
                _ => return Err(read.refuse("a kind the format does not name")),
            },
        });
    }
    let ids: HashSet<&str> = concepts.iter().map(|c: &Concept| &*c.id).collect();
    if ids.len() != concepts.len() {
        return Err(read.refuse("an id is named twice"));
    }
    let count = read.count(4 + 4 + 1)?;
    let mut relations = Vec::with_capacity(count);
    for _ in 0..count {
        let mut end = || {
            let place = read.index(concepts.len())?;
            let concept = concepts.get(place);
            concept
                .map(|c| Arc::clone(&c.id))
                .ok_or_else(|| read.refuse("an id is outside the string table"))
        };
        relations.push(Relation {
            from: end()?,
            to: end()?,
            relation_type: match read.u8()? {
                0 => RelationType::Contains,
                1 => RelationType::DependsOn,
                2 => RelationType::Describes,
                3 => RelationType::RelatedTo,
                4 => RelationType::IsA,
                5 => RelationType::Lists,
                _ => return Err(read.refuse("a relation the format does not name")),
            },
        });
    }
    Ok(MapRows {
        concepts,
        relations,
    })
}

fn begin(view: View, number: u32, source: u8) -> Writer {
    let mut out = Writer::default();
    out.u8(view.tag());
    out.u32(number);
    out.u8(source);
    out
}

/// What follows the graph: the scope, and the ids the view's part names beside the concepts.
fn end(mut out: Writer, view: View, scope: Option<&[u32]>, beside: &[&str]) -> Writer {
    out.flag(scope.is_some());
    if let Some(scope) = scope {
        out.count(scope.len());
        for &place in scope {
            out.u32(place);
        }
    }
    if view != View::Model {
        out.count(beside.len());
        for id in beside {
            out.string(id);
        }
    }
    out
}

/// A request about the folder Rust holds, as far as the view's own part, as the WebView writes it.
pub fn write_held(
    view: View,
    number: u32,
    held: HeldGraph<'_>,
    concepts: usize,
    scope: Option<&[u32]>,
    beside: &[&str],
) -> Writer {
    let mut out = begin(view, number, HELD);
    out.u32(held.open_id);
    out.u32(held.revision);
    out.string(held.language);
    out.count(concepts);
    end(out, view, scope, beside)
}

/// A request that carries its graph, as far as the view's own part, as the WebView writes it: a
/// relation with an end `rows` does not list is left out by the caller, or the request is refused.
pub fn write_carried(
    view: View,
    number: u32,
    rows: &MapRows,
    scope: Option<&[u32]>,
    beside: &[&str],
) -> Writer {
    let mut out = begin(view, number, CARRIED);
    let ids: Vec<String> = rows.concepts.iter().map(|c| c.id.to_string()).collect();
    let places = MapRows::places(&ids);
    let place = |id: &str| places.get(id).copied().unwrap_or(NONE);
    out.count(rows.concepts.len());
    for concept in &rows.concepts {
        out.string(&concept.id);
        out.string(&concept.name);
        out.u8(match concept.kind {
            ConceptKind::Project => 0,
            ConceptKind::Domain => 1,
            ConceptKind::Capability => 2,
            ConceptKind::Element | ConceptKind::Other => 3,
        });
    }
    out.count(rows.relations.len());
    for relation in &rows.relations {
        out.u32(place(&relation.from));
        out.u32(place(&relation.to));
        out.u8(match relation.relation_type {
            RelationType::Contains => 0,
            RelationType::DependsOn => 1,
            RelationType::Describes => 2,
            RelationType::RelatedTo => 3,
            RelationType::IsA => 4,
            RelationType::Lists => 5,
        });
    }
    end(out, view, scope, beside)
}
