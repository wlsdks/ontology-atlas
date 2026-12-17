//! One tree request and its reply. The TypeScript side is
//! `src/shared/lib/open-vault/view-layout/tree-layout-wire.ts`.
//!
//! Request: the shared part (`graph.rs`) and nothing more.
//!
//! Reply, after the shared head: `u32` node count, `u32` loose root or [`NONE`], `u32` relation
//! count, `f64` height of the tree sphere's centre on the trunk axis and `f64` radius; then one
//! column a node: `u32` concept or [`NONE`], `u32` parent ([`NONE`] for node 0), `u32` subtree end,
//! and `u32` counts of concepts, capabilities and elements in the subtree; `u32` starts of what it
//! needs (one more than the nodes) and that list, `u32` starts of what uses it and that list; `f32`
//! position (3 a node), control points (6), width at the parent's end, width at its own, bounding
//! sphere (4), child pitch and reach; `u8` kinds (0 project, 1 domain, 2 capability, 3 element,
//! 4 fork).

use std::time::Instant;

use super::bytes::{Reader, Writer};
use super::graph::{begin_reply, read_graph, source, GraphRequest, NONE};
use super::{View, WireError};
use crate::stop::Stopped;
use crate::tree::{lay_out_tree, NodeKind, TreeLayout, TreeModel};

/// The reply to one request. O(bytes) beside the model and the layout.
pub(super) fn answer(request_bytes: &[u8], stopped: Stopped<'_>) -> Result<Vec<u8>, WireError> {
    let mut read = Reader::new(request_bytes);
    let GraphRequest { number, graph, .. } = read_graph(&mut read, View::Tree)?;
    read.end()?;
    let started = Instant::now();
    if stopped() {
        return Err(WireError::Stopped);
    }
    let model = TreeModel::of(&graph);
    let layout = lay_out_tree(&model, &graph, stopped).ok_or(WireError::Stopped)?;
    if !is_finite(&layout) {
        return Err(WireError::Failed);
    }
    let mut out = begin_reply(View::Tree, number, started);
    write_tree(&mut out, &model, &layout, |concept| source(&graph, concept));
    Ok(out.bytes)
}

/// A bound holds its node's place and its subtree's, so the bounds speak for both.
fn is_finite(layout: &TreeLayout) -> bool {
    layout.sphere.radius.is_finite()
        && layout.bound.iter().flatten().all(|value| value.is_finite())
        && layout
            .width_end
            .iter()
            .chain(&layout.reach)
            .all(|value| value.is_finite())
}

fn write_tree(
    out: &mut Writer,
    model: &TreeModel,
    layout: &TreeLayout,
    source: impl Fn(usize) -> u32,
) {
    out.count(model.len());
    out.u32(model.loose_root.unwrap_or(NONE));
    out.count(model.needs.list.len());
    out.f64(layout.sphere.centre[1]);
    out.f64(layout.sphere.radius);
    for concept in &model.concepts {
        out.u32(concept.map_or(NONE, &source));
    }
    for (node, &parent) in model.parent.iter().enumerate() {
        out.u32(if node == 0 { NONE } else { parent });
    }
    let columns = [
        &model.subtree_end,
        &model.counts.iter().map(|c| c[0]).collect(),
        &model.counts.iter().map(|c| c[1]).collect(),
        &model.counts.iter().map(|c| c[2]).collect(),
        &model.needs.start,
        &model.needs.list,
        &model.used_by.start,
        &model.used_by.list,
    ];
    for &value in columns.into_iter().flatten() {
        out.u32(value);
    }
    let floats = [
        layout.position.as_flattened(),
        layout.control.as_flattened(),
        &layout.width_start,
        &layout.width_end,
        layout.bound.as_flattened(),
        &layout.child_pitch,
        &layout.reach,
    ];
    for &value in floats.into_iter().flatten() {
        out.f32(value);
    }
    for kind in &model.kinds {
        out.u8(match kind {
            NodeKind::Project => 0,
            NodeKind::Domain => 1,
            NodeKind::Capability => 2,
            NodeKind::Element => 3,
            NodeKind::Fork => 4,
        });
    }
}
