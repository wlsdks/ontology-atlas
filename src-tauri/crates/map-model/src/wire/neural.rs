//! Neural's cloud (`map_layout::neural`) as the WebView asks for it. The TypeScript side is
//! `src/shared/lib/open-vault/view-layout/neural-layout-wire.ts`.
//!
//! The request ends with its ids beside the concepts, of which it has none: the view has no
//! settings of its own. The reply, after the shared head, is about the concepts the request draws,
//! in their order: `u32` count, then a column each of `f32` x, y and z in cloud units, `u32` place
//! of the domain whose cluster holds the concept or [`NONE`], and `u32` dependencies it has in
//! either direction; then `u32` count and the places of the domains in id order.

use std::collections::HashMap;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::time::Instant;

use map_layout::Stopped;
use map_layout::concept_graph::ConceptKind as LaidOutKind;
use map_layout::neural::{Cloud, CloudGraph, Link, LinkKind, lay_out_cloud};
use map_layout::wire::{MAX_DOMAINS, NONE, View, WireError, begin_reply};

use super::request::Asked;
use crate::graph::{ConceptKind, RelationType};
use crate::rows::MapRows;

/// The cloud on up to `threads` threads, `stopped` asked between its iterations. A layout that
/// panics or gives a number that is not finite is `Failed`: the view keeps the picture it has.
pub(super) fn answer(
    asked: &Asked<'_>,
    threads: usize,
    started: Instant,
    stopped: Stopped<'_>,
) -> Result<Vec<u8>, WireError> {
    asked.read.end()?;
    let graph = cloud_graph(&asked.rows);
    if graph.domains() > MAX_DOMAINS {
        return Err(WireError::Malformed {
            at: 0,
            reason: "more domains than a map draws",
        });
    }
    let cloud = catch_unwind(AssertUnwindSafe(|| lay_out_cloud(&graph, threads, stopped)))
        .map_err(|_| WireError::Failed)?
        .ok_or(WireError::Stopped)?;
    encode(asked, &cloud, started)
}

/// O(concepts + relations).
fn cloud_graph(rows: &MapRows) -> CloudGraph<'_> {
    let kind = |kind| match kind {
        ConceptKind::Project => LaidOutKind::Project,
        ConceptKind::Domain => LaidOutKind::Domain,
        ConceptKind::Capability => LaidOutKind::Capability,
        ConceptKind::Element | ConceptKind::Other => LaidOutKind::Element,
    };
    let at: HashMap<&str, usize> = rows
        .concepts
        .iter()
        .enumerate()
        .map(|(at, concept)| (&*concept.id, at))
        .collect();
    let links = rows.relations.iter().filter_map(|relation| {
        Some(Link {
            from: *at.get(&*relation.from)?,
            to: *at.get(&*relation.to)?,
            kind: match relation.relation_type {
                RelationType::Contains => LinkKind::Contains,
                RelationType::DependsOn => LinkKind::DependsOn,
                RelationType::Lists
                | RelationType::Describes
                | RelationType::RelatedTo
                | RelationType::IsA => LinkKind::Other,
            },
        })
    });
    let concepts = rows.concepts.iter().map(|c| (&*c.id, kind(c.kind)));
    CloudGraph::new(concepts.collect(), links)
}

/// `at` as a reply carries it, unless that is no finite number.
#[expect(
    clippy::cast_possible_truncation,
    reason = "a reply carries single floats"
)]
fn drawn(at: f64) -> Option<f32> {
    Some(at as f32).filter(|at| at.is_finite())
}

fn encode(asked: &Asked<'_>, cloud: &Cloud, started: Instant) -> Result<Vec<u8>, WireError> {
    let places = MapRows::places(&asked.ids);
    let concepts = &asked.rows.concepts;
    let place = |at: usize| {
        let concept = concepts.get(at);
        concept
            .and_then(|c| places.get(&*c.id).copied())
            .unwrap_or(NONE)
    };
    let mut out = begin_reply(View::Neural, asked.number, started);
    out.count(cloud.places.len());
    for axis in 0..3 {
        for at in cloud.places.iter().filter_map(|point| point.get(axis)) {
            out.f32(drawn(*at).ok_or(WireError::Failed)?);
        }
    }
    for domain in &cloud.clusters {
        out.u32(domain.map_or(NONE, place));
    }
    for &count in &cloud.dependencies {
        out.u32(count);
    }
    out.count(cloud.domains.len());
    for &domain in &cloud.domains {
        out.u32(place(domain));
    }
    Ok(out.bytes)
}
