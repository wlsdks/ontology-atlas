//! What no Flat layout draws: an open branch, and a map without a domain. The TypeScript side is
//! `src/shared/lib/open-vault/view-layout/branch-layout-wire.ts`.
//!
//! The part of a request that is its own begins with a `u8`, what is laid out:
//!
//! * 0, the scope as a dial; it holds a domain. `f64` pitch, pitch of the loose concepts, and c and
//!   k0 of their spiral.
//! * 1, a branch on rings by depth: the ring settings; `f64` first ring of a branch one, two, and
//!   three or more deep; `u32` count, each a place, the parent's index in this list or [`NONE`], and
//!   `u32` depth, the branch's own concept first.
//! * 2, a map on rings by kind: the ring settings; a flag, 1 where a person can open what is folded;
//!   `u32` count, which is that of the concepts, each the parent's place or [`NONE`] and a flag, 1
//!   while it is folded behind a chip.
//!
//! The ring settings: `f64` rings of the domains, the capabilities and the elements; `f64` radii of
//! the project, a domain, a capability and an element; `u32` most children a fan holds; `u8` how
//! more are set out (0 disc, 1 fan, 2 ring, 3 column).
//!
//! The reply, after the shared head. Of rings: `u32` count and `f64` x, y of each entry as the
//! request listed them. Of a dial: `u32` capabilities shown beside a domain; extent as `f64` min x,
//! min y, max x, max y; the loose disc as `f64` centre x, y and radius; `u32` cluster count, each a
//! domain, `f64` x, y, a flag, 1 when it opens rightward, `u32` pair, `f64` corridor x and
//! footprint, `u32` item count, each a capability or [`NONE`] for the domain's own elements and
//! `f64` x, y; `u32` count of the other concepts, each a place and `f64` x, y; then `u32` length and
//! the model's reply about the same scope, its duration 0 since the head's covers both, so one
//! answer opens the branch.

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::time::Instant;

use map_layout::radial::{
    BranchConcept, Dial, DialCapability, DialDomain, DialGraph, DialPitches, ExpandStructure,
    Radii, RingConcept, RingSettings, Rings, Side, Tier, lay_out_branch_rings, lay_out_dial,
    lay_out_rings,
};
use map_layout::wire::bytes::{Reader, Writer};
use map_layout::wire::{NONE, View, WireError, begin_reply};
use map_layout::{Point, Stopped};

use super::model;
use super::request::Asked;
use crate::graph::{ConceptKind, MapGraph};
use crate::model::MapModel;
use crate::rows::MapRows;

const DIAL: u8 = 0;
const BRANCH_RINGS: u8 = 1;
const MAP_RINGS: u8 = 2;

/// Where a reply's head holds how long it took.
const DURATION: std::ops::Range<usize> = 6..10;

pub(super) fn answer(
    mut asked: Asked<'_>,
    started: Instant,
    stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    let lay_out = match asked.read.u8()? {
        DIAL => dial,
        BRANCH_RINGS => branch_rings,
        MAP_RINGS => map_rings,
        _ => {
            let refused = asked.read.refuse("a branch the format does not name");
            return Err(refused);
        }
    };
    catch_unwind(AssertUnwindSafe(|| lay_out(asked, started, stopped)))
        .unwrap_or(Err(WireError::Failed))
}

fn ring_settings(read: &mut Reader<'_>) -> Result<RingSettings, WireError> {
    Ok(RingSettings {
        rings: Rings {
            domain: read.f64()?,
            capability: read.f64()?,
            element: read.f64()?,
        },
        radii: Radii {
            project: read.f64()?,
            domain: read.f64()?,
            capability: read.f64()?,
            element: read.f64()?,
        },
        fan_most: usize::try_from(read.u32()?).unwrap_or(usize::MAX),
        structure: match read.u8()? {
            0 => ExpandStructure::Disc,
            1 => ExpandStructure::Fan,
            2 => ExpandStructure::Ring,
            3 => ExpandStructure::Column,
            _ => return Err(read.refuse("a structure the format does not name")),
        },
    })
}

/// The parent of one of `count` entries.
fn parent(read: &mut Reader<'_>, count: usize) -> Result<Option<usize>, WireError> {
    let at = read.u32()?;
    if at == NONE {
        return Ok(None);
    }
    match usize::try_from(at) {
        Ok(at) if at < count => Ok(Some(at)),
        _ => Err(read.refuse("a parent outside the list")),
    }
}

fn branch_rings(
    mut asked: Asked<'_>,
    started: Instant,
    stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    let read = &mut asked.read;
    let settings = ring_settings(read)?;
    let fill = [read.f64()?, read.f64()?, read.f64()?];
    let count = read.count(4 + 4 + 4)?;
    let mut concepts = Vec::with_capacity(count);
    for _ in 0..count {
        let id = asked.ids.get(read.index(asked.ids.len())?);
        concepts.push(BranchConcept {
            id: id.map_or("", String::as_str),
            parent: parent(read, count)?,
            depth: read.u32()?,
        });
    }
    read.end()?;
    let places = lay_out_branch_rings(&concepts, fill, &settings, stopped);
    ring_reply(asked.number, started, &places.ok_or(WireError::Stopped)?)
}

fn map_rings(
    mut asked: Asked<'_>,
    started: Instant,
    stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    let read = &mut asked.read;
    let settings = ring_settings(read)?;
    let folds_open = read.flag()?;
    let count = read.count(4 + 1)?;
    if count != asked.rows.concepts.len() {
        return Err(read.refuse("another number of concepts than the map draws"));
    }
    let mut concepts = Vec::with_capacity(count);
    for concept in &asked.rows.concepts {
        concepts.push(RingConcept {
            id: &concept.id,
            tier: match concept.kind {
                ConceptKind::Project => Tier::Project,
                ConceptKind::Domain => Tier::Domain,
                ConceptKind::Capability => Tier::Capability,
                ConceptKind::Element | ConceptKind::Other => Tier::Element,
            },
            parent: parent(read, count)?,
            folded: read.flag()?,
        });
    }
    read.end()?;
    let places = lay_out_rings(&concepts, folds_open, &settings, stopped);
    ring_reply(asked.number, started, &places.ok_or(WireError::Stopped)?)
}

fn ring_reply(number: u32, started: Instant, places: &[Point]) -> Result<Vec<u8>, WireError> {
    if !places.iter().copied().all(is_finite) {
        return Err(WireError::Failed);
    }
    let mut out = begin_reply(View::Branch, number, started);
    out.count(places.len());
    for &at in places {
        point(&mut out, at);
    }
    Ok(out.bytes)
}

fn is_finite(at: Point) -> bool {
    at.x.is_finite() && at.y.is_finite()
}

fn point(out: &mut Writer, at: Point) {
    out.f64(at.x);
    out.f64(at.y);
}

fn dial(
    mut asked: Asked<'_>,
    started: Instant,
    stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    let read = &mut asked.read;
    let pitches = DialPitches {
        pitch: read.f64()?,
        orphan_pitch: read.f64()?,
        spiral_c: read.f64()?,
        spiral_k0: read.f64()?,
    };
    if pitches.pitch <= 0.0 {
        return Err(read.refuse("a dial without a pitch"));
    }
    read.end()?;
    let graph = MapGraph::new(asked.rows.concepts, asked.rows.relations);
    let model = graph.model();
    let places = MapRows::places(&asked.ids);
    let held = dial_graph(&model, &places);
    if held.domains.is_empty() {
        return Err(asked.read.refuse("a branch that holds no domain"));
    }
    let dial = lay_out_dial(&held, &pitches, stopped).ok_or(WireError::Stopped)?;
    let e = dial.extent;
    // Every place of the dial lies inside what these bound or a whole number of pitches beyond it.
    if ![e.min_x, e.min_y, e.max_x, e.max_y]
        .into_iter()
        .all(f64::is_finite)
    {
        return Err(WireError::Failed);
    }
    let mut out = begin_reply(View::Branch, asked.number, started);
    write_dial(&mut out, &dial);
    let mut model = model::encode(asked.number, &model, &places, started);
    // A second duration would make the same request's replies differ past their own head.
    if let Some(duration) = model.get_mut(DURATION) {
        duration.fill(0);
    }
    out.count(model.len());
    out.bytes.extend_from_slice(&model);
    Ok(out.bytes)
}

/// What the dial places, its domains in their order round the circle.
fn dial_graph(model: &MapModel<'_>, places: &HashMap<&str, u32>) -> DialGraph {
    let place = |id: &str| places.get(id).copied().unwrap_or(NONE);
    let all = |ids: &[&str]| ids.iter().map(|id| place(id)).collect::<Vec<u32>>();
    let elements: HashMap<&str, &[&str]> = (model.capabilities.iter())
        .map(|c| (c.id, c.elements.as_slice()))
        .collect();
    let domains: HashMap<&str, _> = model.domains.iter().map(|d| (d.id, d)).collect();
    let domains = model.order.iter().filter_map(|id| domains.get(id));
    DialGraph {
        project: model.project.map(|project| place(project.id)),
        domains: domains
            .map(|domain| DialDomain {
                concept: place(domain.id),
                dependents: domain.dependents,
                capabilities: (domain.capabilities.iter())
                    .map(|id| DialCapability {
                        concept: place(id),
                        elements: elements.get(id).map_or_else(Vec::new, |ids| all(ids)),
                    })
                    .collect(),
                elements: all(&domain.elements),
            })
            .collect(),
        loose: all(&model.loose),
    }
}

fn write_dial(out: &mut Writer, dial: &Dial) {
    out.count(dial.preview_rows);
    let e = dial.extent;
    for value in [e.min_x, e.min_y, e.max_x, e.max_y] {
        out.f64(value);
    }
    point(out, dial.orphans.centre);
    out.f64(dial.orphans.radius);
    out.count(dial.clusters.len());
    for cluster in &dial.clusters {
        out.u32(cluster.domain);
        point(out, cluster.chip);
        out.flag(cluster.side == Side::Right);
        out.count(cluster.pair);
        out.f64(cluster.corridor_x);
        out.f64(cluster.footprint);
        out.count(cluster.items.len());
        for item in &cluster.items {
            out.u32(item.concept.unwrap_or(NONE));
            point(out, item.at);
        }
    }
    out.count(dial.places.len());
    for &(concept, at) in &dial.places {
        out.u32(concept);
        point(out, at);
    }
}
