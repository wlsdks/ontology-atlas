//! What a Flat request says beside the graph: the tokens, the frame and the pins. The format is
//! stated in `wire/mod.rs`.

use std::collections::HashMap;

use super::WireError;
use super::bytes::{Reader, Writer};
use crate::seed::{by_id, whole_count};
use crate::{AreaPx, Bounds, FittedScales, Frame, LayoutTokens, Pins, Point, Title};

/// The largest count a round token may ask for. The three counts bound the domains' ForceAtlas2
/// iterations, each cluster's ForceAtlas2 iterations before its size cut, and each cluster's
/// separation rounds, so a body can ask at most 2.5, 4.2 and 16.7 times today's (400, 240, 60).
pub const MAX_ROUNDS: u32 = 1_000;

/// The most domains a layout takes. The largest folder the performance work plans for, 50,000
/// files of the `all` shape, holds 200 (`docs/specs/2026-11-20-large-folders-load-gradually.md`);
/// ten times that keeps the O(D²) domain passes near 4 million pairs.
pub const MAX_DOMAINS: usize = 2_048;

/// How a Flat map is laid out, whatever its graph.
#[derive(Clone, Debug, PartialEq)]
pub struct FlatSettings {
    pub tokens: LayoutTokens,
    pub frame: Option<Frame>,
    pub pins: Option<Pins>,
}

/// Map entries in id order, so equal maps give equal bytes whatever order they were filled in.
fn sorted<V: Copy>(map: &HashMap<String, V>) -> Vec<(&str, V)> {
    let mut entries: Vec<(&str, V)> = map.iter().map(|(id, &v)| (id.as_str(), v)).collect();
    entries.sort_by(|a, b| by_id(a.0, b.0));
    entries
}

fn tokens_in_order(t: &LayoutTokens) -> [f64; 19] {
    [
        t.cap_spacing,
        t.domain_clearance,
        t.cluster_gap,
        t.hub_clearance,
        t.aspect,
        t.element_pitch,
        t.element_hole,
        t.orphan_pitch,
        t.flow_weight,
        t.anchor_weight,
        t.anchor_reach,
        f64::from(t.domain_iterations),
        f64::from(t.capability_iterations),
        f64::from(t.relax_rounds),
        t.title_drop_px,
        t.title_half_px,
        t.project_channel_px,
        t.project_block_air_px,
        t.project_held_px,
    ]
}

/// The place a writer gives an id; an id gets the same one each time.
type PlaceOf<'p> = &'p mut dyn FnMut(&str) -> u32;

/// Writes the settings as the WebView does, each id as the place `place_of` gives it.
/// O(map entries · log).
pub fn write_settings(out: &mut Writer, settings: &FlatSettings, place_of: PlaceOf<'_>) {
    for value in tokens_in_order(&settings.tokens) {
        out.f64(value);
    }
    out.flag(settings.frame.is_some());
    if let Some(frame) = &settings.frame {
        out.flag(frame.area_px.is_some());
        if let Some(area) = frame.area_px {
            out.f64(area.width);
            out.f64(area.height);
        }
        out.f64(frame.cap_disc_px);
        out.f64(frame.hub_px);
        write_titles(out, &frame.titles, place_of);
        out.flag(frame.compact_titles.is_some());
        if let Some(rows) = &frame.compact_titles {
            write_titles(out, rows, place_of);
        }
    }
    out.flag(settings.pins.is_some());
    if let Some(pins) = &settings.pins {
        write_points(out, &pins.positions, place_of);
        write_points(out, &pins.seeds, place_of);
        out.flag(pins.compact_titles);
        write_fitted(out, pins.fitted_at.as_ref());
        out.count(pins.names.len());
        for b in &pins.names {
            for side in [b.min_x, b.min_y, b.max_x, b.max_y] {
                out.f64(side);
            }
        }
    }
}

fn write_titles(out: &mut Writer, map: &HashMap<String, Title>, place_of: PlaceOf<'_>) {
    let entries = sorted(map);
    out.count(entries.len());
    for (id, t) in entries {
        out.u32(place_of(id));
        out.f64(t.half_width_px);
        out.f64(t.top_px);
        out.f64(t.bottom_px);
    }
}

fn write_points(out: &mut Writer, map: &HashMap<String, Point>, place_of: PlaceOf<'_>) {
    let entries = sorted(map);
    out.count(entries.len());
    for (id, p) in entries {
        out.u32(place_of(id));
        out.f64(p.x);
        out.f64(p.y);
    }
}

pub(super) fn write_fitted(out: &mut Writer, fitted: Option<&FittedScales>) {
    out.flag(fitted.is_some());
    if let Some(f) = fitted {
        out.f64(f.world_per_px);
        out.f64(f.member_world_per_px);
        for side in [f.area_width_px, f.area_height_px] {
            out.flag(side.is_some());
            if let Some(px) = side {
                out.f64(px);
            }
        }
    }
}

pub(super) fn read_fitted(read: &mut Reader<'_>) -> Result<Option<FittedScales>, WireError> {
    if !read.flag()? {
        return Ok(None);
    }
    let world_per_px = read.f64()?;
    let member_world_per_px = read.f64()?;
    let mut side = || -> Result<Option<f64>, WireError> {
        if read.flag()? {
            Ok(Some(read.f64()?))
        } else {
            Ok(None)
        }
    };
    let area_width_px = side()?;
    let area_height_px = side()?;
    Ok(Some(FittedScales {
        world_per_px,
        member_world_per_px,
        area_width_px,
        area_height_px,
    }))
}

fn read_rounds(read: &mut Reader<'_>) -> Result<u32, WireError> {
    let value = read.f64()?;
    if value < 0.0 || value > f64::from(MAX_ROUNDS) || value.fract() != 0.0 {
        return Err(read.refuse("an iteration count is not a whole number up to the limit"));
    }
    Ok(whole_count(value))
}

fn read_tokens(read: &mut Reader<'_>) -> Result<LayoutTokens, WireError> {
    Ok(LayoutTokens {
        cap_spacing: read.f64()?,
        domain_clearance: read.f64()?,
        cluster_gap: read.f64()?,
        hub_clearance: read.f64()?,
        aspect: read.f64()?,
        element_pitch: read.f64()?,
        element_hole: read.f64()?,
        orphan_pitch: read.f64()?,
        flow_weight: read.f64()?,
        anchor_weight: read.f64()?,
        anchor_reach: read.f64()?,
        domain_iterations: read_rounds(read)?,
        capability_iterations: read_rounds(read)?,
        relax_rounds: read_rounds(read)?,
        title_drop_px: read.f64()?,
        title_half_px: read.f64()?,
        project_channel_px: read.f64()?,
        project_block_air_px: read.f64()?,
        project_held_px: read.f64()?,
    })
}

fn read_titles(
    read: &mut Reader<'_>,
    table: &[String],
) -> Result<HashMap<String, Title>, WireError> {
    let count = read.count(4 + 3 * 8)?;
    let mut titles = HashMap::with_capacity(count);
    for _ in 0..count {
        let id = read.id(table)?;
        let title = Title {
            half_width_px: read.f64()?,
            top_px: read.f64()?,
            bottom_px: read.f64()?,
        };
        titles.insert(id, title);
    }
    Ok(titles)
}

fn read_points(
    read: &mut Reader<'_>,
    table: &[String],
) -> Result<HashMap<String, Point>, WireError> {
    let count = read.count(4 + 2 * 8)?;
    let mut points = HashMap::with_capacity(count);
    for _ in 0..count {
        let id = read.id(table)?;
        let at = Point {
            x: read.f64()?,
            y: read.f64()?,
        };
        points.insert(id, at);
    }
    Ok(points)
}

fn read_boxes(read: &mut Reader<'_>) -> Result<Vec<Bounds>, WireError> {
    let count = read.count(4 * 8)?;
    let mut boxes = Vec::with_capacity(count);
    for _ in 0..count {
        boxes.push(Bounds {
            min_x: read.f64()?,
            min_y: read.f64()?,
            max_x: read.f64()?,
            max_y: read.f64()?,
        });
    }
    Ok(boxes)
}

/// Reads the settings to the end of the request; `table` names the ids. Every count is checked
/// against the bytes left and every id against the table before anything is allocated. O(bytes).
pub fn read_settings(read: &mut Reader<'_>, table: &[String]) -> Result<FlatSettings, WireError> {
    let tokens = read_tokens(read)?;
    let frame = if read.flag()? {
        let area_px = if read.flag()? {
            Some(AreaPx {
                width: read.f64()?,
                height: read.f64()?,
            })
        } else {
            None
        };
        let (cap_disc_px, hub_px) = (read.f64()?, read.f64()?);
        let titles = read_titles(read, table)?;
        let compact_titles = if read.flag()? {
            Some(read_titles(read, table)?)
        } else {
            None
        };
        Some(Frame {
            area_px,
            titles,
            compact_titles,
            cap_disc_px,
            hub_px,
        })
    } else {
        None
    };
    let pins = if read.flag()? {
        Some(Pins {
            positions: read_points(read, table)?,
            seeds: read_points(read, table)?,
            compact_titles: read.flag()?,
            fitted_at: read_fitted(read)?,
            names: read_boxes(read)?,
        })
    } else {
        None
    };
    read.end()?;
    Ok(FlatSettings {
        tokens,
        frame,
        pins,
    })
}
