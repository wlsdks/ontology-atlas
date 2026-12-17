//! What a hex board's and a tree's request share, and how both replies begin.
//!
//! Request: `u8` view tag; `u32` number; `u32` string count and the strings; `u32` concept count,
//! each a `u32` string and `u8` kind (0 project, 1 domain, 2 capability, 3 element); `u32` relation
//! count, each two `u32` strings and a `u8` relation (0 the first contains the second, 1 the first
//! belongs to the second, 2 the first depends on the second). A reply names a concept by its place
//! in that list, so no id crosses back.
//!
//! Reply: `u8` view tag; `u32` number; `u8` 0, where the Flat reply holds its outcome; `u32`
//! duration in µs. A column is every entry's value in turn, its length known from counts before it.

use std::time::Instant;

use super::bytes::{Reader, Writer};
use super::request::MAX_DOMAINS;
use super::{duration_us, View, WireError};
use crate::concept_graph::{ConceptGraph, ConceptKind, Relation};

/// What a reply writes where an entry names no concept, tile or node.
pub(super) const NONE: u32 = u32::MAX;

pub(super) struct GraphRequest<'a> {
    pub(super) number: u32,
    pub(super) strings: Vec<&'a str>,
    pub(super) graph: ConceptGraph<'a>,
}

/// Reads the shared part. More domains than [`MAX_DOMAINS`] are refused: both layouts compare
/// domains with one another. O(bytes + V log V).
pub(super) fn read_graph<'a>(
    read: &mut Reader<'a>,
    view: View,
) -> Result<GraphRequest<'a>, WireError> {
    if read.u8()? != view.tag() {
        return Err(read.refuse("another view"));
    }
    let number = read.u32()?;
    let string_count = read.count(4)?;
    let mut strings = Vec::with_capacity(string_count);
    for _ in 0..string_count {
        strings.push(read.text()?);
    }
    let concept_count = read.count(4 + 1)?;
    let mut concepts = Vec::with_capacity(concept_count);
    let mut domains = 0_usize;
    for _ in 0..concept_count {
        let id = string_of(read, &strings)?;
        let kind = match read.u8()? {
            0 => ConceptKind::Project,
            1 => ConceptKind::Domain,
            2 => ConceptKind::Capability,
            3 => ConceptKind::Element,
            _ => return Err(read.refuse("a kind the format does not name")),
        };
        domains += usize::from(kind == ConceptKind::Domain);
        concepts.push((id, kind));
    }
    if domains > MAX_DOMAINS {
        return Err(read.refuse("too many domains"));
    }
    let relation_count = read.count(4 + 4 + 1)?;
    let mut relations = Vec::with_capacity(relation_count);
    for _ in 0..relation_count {
        let (from, to) = (string_of(read, &strings)?, string_of(read, &strings)?);
        let relation = match read.u8()? {
            0 => Relation::Contains,
            1 => Relation::BelongsTo,
            2 => Relation::DependsOn,
            _ => return Err(read.refuse("a relation the format does not name")),
        };
        relations.push((from, to, relation));
    }
    Ok(GraphRequest {
        number,
        strings,
        graph: ConceptGraph::new(concepts, relations),
    })
}

pub(super) fn string_of<'a>(
    read: &mut Reader<'a>,
    strings: &[&'a str],
) -> Result<&'a str, WireError> {
    let index = read.index(strings.len())?;
    strings
        .get(index)
        .copied()
        .ok_or_else(|| read.refuse("an id is outside the string table"))
}

pub(super) fn begin_reply(view: View, number: u32, started: Instant) -> Writer {
    let mut out = Writer::default();
    out.u8(view.tag());
    out.u32(number);
    out.u8(0);
    out.u32(duration_us(started));
    out
}

/// A concept as the request listed it.
pub(super) fn source(graph: &ConceptGraph<'_>, concept: usize) -> u32 {
    graph.concept(concept).map_or(NONE, |c| c.source)
}
