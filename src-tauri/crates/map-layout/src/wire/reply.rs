//! A layout reply: where every concept went, in the order the layout placed it, with each
//! cluster's items and elements in laid-out order. The format is stated in `wire/mod.rs`.

use std::collections::HashMap;

use super::bytes::{Reader, Writer};
use super::settings::{read_fitted, write_fitted};
use super::{View, WireError};
use crate::{Bounds, FittedScales, FlatLayout};

/// The id written for a domain's item that holds its elements outside any capability.
const DIRECT_ITEM: u32 = u32::MAX;

/// How the reply's positions were made.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// The layout ran to the end.
    Settled,
    /// The layout panicked or gave a position that is not finite, so every concept is at its
    /// starting place (`seeded_flat_layout`). Never remembered as pins.
    Seeded,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ReplyItem {
    /// `None` for the domain's direct item.
    pub id: Option<String>,
    pub x: f32,
    pub y: f32,
    pub element_ids: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct ReplyCluster {
    pub domain_id: String,
    pub footprint: f64,
    pub items: Vec<ReplyItem>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Reply {
    pub number: u32,
    pub outcome: Outcome,
    /// The layout's own time, from the request read to the picture made.
    pub duration_us: u32,
    pub compact_titles: bool,
    /// Exactly as the layout gave them, so the next request's refit test holds.
    pub fitted_at: Option<FittedScales>,
    pub extent: Bounds,
    pub positions: Vec<(String, f32, f32)>,
    pub clusters: Vec<ReplyCluster>,
    pub orphan_ids: Vec<String>,
    pub crowded: Vec<String>,
}

impl Reply {
    /// A layout's picture, positions narrowed to `f32`. O(concepts).
    pub fn of_layout(number: u32, outcome: Outcome, duration_us: u32, layout: &FlatLayout) -> Self {
        let item_at: HashMap<&str, (f32, f32)> = layout
            .item_at
            .iter()
            .map(|(id, p)| (id.as_str(), (p.x as f32, p.y as f32)))
            .collect();
        Self {
            number,
            outcome,
            duration_us,
            compact_titles: layout.compact_titles,
            fitted_at: layout.fitted_at,
            extent: layout.extent,
            positions: layout
                .positions
                .iter()
                .map(|(id, p)| (id.clone(), p.x as f32, p.y as f32))
                .collect(),
            clusters: layout
                .clusters
                .iter()
                .map(|c| ReplyCluster {
                    domain_id: c.domain_id.clone(),
                    footprint: c.footprint,
                    items: c
                        .items
                        .iter()
                        .map(|item| {
                            let (x, y) = item_at
                                .get(item.id.as_str())
                                .copied()
                                .unwrap_or((f32::NAN, f32::NAN));
                            ReplyItem {
                                id: (!item.direct).then(|| item.id.clone()),
                                x,
                                y,
                                element_ids: item.element_ids.clone(),
                            }
                        })
                        .collect(),
                })
                .collect(),
            orphan_ids: layout.orphan_ids.clone(),
            crowded: layout.crowded.clone(),
        }
    }

    /// Whether every number would cross as a finite value: a layout that is not is answered with
    /// the seeded placement instead.
    pub fn is_finite(&self) -> bool {
        let e = &self.extent;
        let fitted = self.fitted_at.is_none_or(|f| {
            [f.world_per_px, f.member_world_per_px]
                .into_iter()
                .chain(f.area_width_px)
                .chain(f.area_height_px)
                .all(f64::is_finite)
        });
        fitted
            && [e.min_x, e.min_y, e.max_x, e.max_y]
                .into_iter()
                .all(f64::is_finite)
            && self
                .positions
                .iter()
                .all(|&(_, x, y)| x.is_finite() && y.is_finite())
            && self.clusters.iter().all(|c| {
                c.footprint.is_finite()
                    && c.items
                        .iter()
                        .all(|item| item.x.is_finite() && item.y.is_finite())
            })
    }
}

/// Writes a reply over the request's string table. An id the table lacks fails the reply, since a
/// layout places only ids its request named. O(bytes).
pub fn encode_reply(reply: &Reply, ids: &[String]) -> Result<Vec<u8>, WireError> {
    let index: HashMap<&str, u32> = ids
        .iter()
        .zip(0_u32..)
        .map(|(id, k)| (id.as_str(), k))
        .collect();
    let position = |id: &str| index.get(id).copied().ok_or(WireError::Failed);
    let mut out = Writer::default();
    out.u8(View::Flat.tag());
    out.u32(reply.number);
    out.u8(match reply.outcome {
        Outcome::Settled => 0,
        Outcome::Seeded => 1,
    });
    out.u32(reply.duration_us);
    out.flag(reply.compact_titles);
    write_fitted(&mut out, reply.fitted_at.as_ref());
    let e = &reply.extent;
    for value in [e.min_x, e.min_y, e.max_x, e.max_y] {
        out.f64(value);
    }
    out.count(reply.positions.len());
    for (id, x, y) in &reply.positions {
        out.u32(position(id)?);
        out.f32(*x);
        out.f32(*y);
    }
    out.count(reply.clusters.len());
    for c in &reply.clusters {
        out.u32(position(&c.domain_id)?);
        out.f64(c.footprint);
        out.count(c.items.len());
        for item in &c.items {
            out.u32(match &item.id {
                Some(id) => position(id)?,
                None => DIRECT_ITEM,
            });
            out.f32(item.x);
            out.f32(item.y);
            out.count(item.element_ids.len());
            for id in &item.element_ids {
                out.u32(position(id)?);
            }
        }
    }
    for ids in [&reply.orphan_ids, &reply.crowded] {
        out.count(ids.len());
        for id in ids {
            out.u32(position(id)?);
        }
    }
    Ok(out.bytes)
}

/// Reads a reply against the string table of the request it answers. O(bytes).
pub fn decode_reply(bytes: &[u8], ids: &[String]) -> Result<Reply, WireError> {
    let mut read = Reader::new(bytes);
    if read.u8()? != View::Flat.tag() {
        return Err(read.refuse("another wire version"));
    }
    let number = read.u32()?;
    let outcome = match read.u8()? {
        0 => Outcome::Settled,
        1 => Outcome::Seeded,
        _ => return Err(read.refuse("an outcome the format does not name")),
    };
    let duration_us = read.u32()?;
    let compact_titles = read.flag()?;
    let fitted_at = read_fitted(&mut read)?;
    let extent = Bounds {
        min_x: read.f64()?,
        min_y: read.f64()?,
        max_x: read.f64()?,
        max_y: read.f64()?,
    };
    let position_count = read.count(4 + 2 * 4)?;
    let mut positions = Vec::with_capacity(position_count);
    for _ in 0..position_count {
        positions.push((read.id(ids)?, read.f32()?, read.f32()?));
    }
    let cluster_count = read.count(4 + 8 + 4)?;
    let mut clusters = Vec::with_capacity(cluster_count);
    for _ in 0..cluster_count {
        let domain_id = read.id(ids)?;
        let footprint = read.f64()?;
        let item_count = read.count(4 + 2 * 4 + 4)?;
        let mut items = Vec::with_capacity(item_count);
        for _ in 0..item_count {
            let id = match read.u32()? {
                DIRECT_ITEM => None,
                k => Some(
                    usize::try_from(k)
                        .ok()
                        .and_then(|k| ids.get(k))
                        .cloned()
                        .ok_or_else(|| read.refuse("an id is outside the string table"))?,
                ),
            };
            items.push(ReplyItem {
                id,
                x: read.f32()?,
                y: read.f32()?,
                element_ids: read.ids(ids)?,
            });
        }
        clusters.push(ReplyCluster {
            domain_id,
            footprint,
            items,
        });
    }
    let orphan_ids = read.ids(ids)?;
    let crowded = read.ids(ids)?;
    read.end()?;
    Ok(Reply {
        number,
        outcome,
        duration_us,
        compact_titles,
        fitted_at,
        extent,
        positions,
        clusters,
        orphan_ids,
        crowded,
    })
}
