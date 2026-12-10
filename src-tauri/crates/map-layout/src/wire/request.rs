//! A layout request: the model the WebView is about to draw, its domain order, tokens, frame and
//! pins. The format is stated in `wire/mod.rs`.

use std::collections::{HashMap, HashSet};

use super::bytes::{Interner, Reader, Writer};
use super::{WireError, WIRE_VERSION};
use crate::seed::by_id;
use crate::{
    AreaPx, Capability, CapabilityDependency, DialModel, Domain, DomainFlow, FittedScales, Frame,
    LayoutTokens, Pins, Point, Title,
};

/// The largest count a round token may ask for. The three counts bound the domains' ForceAtlas2
/// iterations, each cluster's ForceAtlas2 iterations before its size cut, and each cluster's
/// separation rounds, so a body can ask at most 2.5, 4.2 and 16.7 times today's (400, 240, 60).
pub const MAX_ROUNDS: u32 = 1_000;

/// The most domains a request may name. The largest folder the performance work plans for, 50,000
/// files of the `all` shape, holds 200 (`docs/specs/2026-11-20-large-folders-load-gradually.md`);
/// ten times that keeps the O(D²) domain passes near 4 million pairs.
pub const MAX_DOMAINS: usize = 2_048;

/// Everything one layout needs, as `layout_flat_graph` takes it.
#[derive(Clone, Debug, PartialEq)]
pub struct Request {
    pub number: u32,
    pub tokens: LayoutTokens,
    pub frame: Option<Frame>,
    pub model: DialModel,
    pub order: Vec<String>,
    pub pins: Option<Pins>,
}

/// Map entries in id order, so equal maps give equal bytes whatever order they were filled in.
fn sorted<V: Copy>(map: &HashMap<String, V>) -> Vec<(&str, V)> {
    let mut entries: Vec<(&str, V)> = map.iter().map(|(id, &v)| (id.as_str(), v)).collect();
    entries.sort_by(|a, b| by_id(a.0, b.0));
    entries
}

fn tokens_in_order(t: &LayoutTokens) -> [f64; 16] {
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
    ]
}

/// Bytes 0 to 4: the version and the request number, the only bytes a newer request for the same
/// picture changes.
const KEY_FROM: usize = 5;

/// What decides a request's picture: its bytes after the version and number. Two requests with
/// equal keys get the same layout, so a kept reply can answer the second. O(1).
pub fn request_key(request_bytes: &[u8]) -> &[u8] {
    request_bytes.get(KEY_FROM..).unwrap_or_default()
}

/// Writes a request; ids are numbered in the order first written. O(bytes + map entries · log).
pub fn encode_request(request: &Request) -> Vec<u8> {
    let mut head = Writer::default();
    head.u8(WIRE_VERSION);
    head.u32(request.number);
    for value in tokens_in_order(&request.tokens) {
        head.f64(value);
    }
    head.flag(request.frame.is_some());
    if let Some(frame) = &request.frame {
        head.flag(frame.area_px.is_some());
        if let Some(area) = frame.area_px {
            head.f64(area.width);
            head.f64(area.height);
        }
        head.f64(frame.cap_disc_px);
        head.f64(frame.hub_px);
    }

    let mut ids = Interner::default();
    let mut body = Writer::default();
    let model = &request.model;
    body.flag(model.project_id.is_some());
    if let Some(project) = &model.project_id {
        body.u32(ids.id(project));
    }
    body.count(model.domains.len());
    for d in &model.domains {
        body.u32(ids.id(&d.id));
        id_list(&mut body, &mut ids, &d.capability_ids);
        id_list(&mut body, &mut ids, &d.direct_element_ids);
    }
    body.count(model.capabilities.len());
    for c in &model.capabilities {
        body.u32(ids.id(&c.id));
        id_list(&mut body, &mut ids, &c.element_ids);
    }
    id_list(&mut body, &mut ids, &request.order);
    body.count(model.flows.len());
    for f in &model.flows {
        body.u32(ids.id(&f.a));
        body.u32(ids.id(&f.b));
        body.f64(f.total);
    }
    body.count(model.capability_dependencies.len());
    for dep in &model.capability_dependencies {
        for id in [&dep.from, &dep.to, &dep.from_domain, &dep.to_domain] {
            body.u32(ids.id(id));
        }
    }
    id_list(&mut body, &mut ids, &model.orphan_ids);
    if let Some(frame) = &request.frame {
        write_titles(&mut body, &mut ids, &frame.titles);
        body.flag(frame.compact_titles.is_some());
        if let Some(rows) = &frame.compact_titles {
            write_titles(&mut body, &mut ids, rows);
        }
    }
    body.flag(request.pins.is_some());
    if let Some(pins) = &request.pins {
        write_points(&mut body, &mut ids, &pins.positions);
        write_points(&mut body, &mut ids, &pins.seeds);
        body.flag(pins.compact_titles);
        write_fitted(&mut body, pins.fitted_at.as_ref());
    }

    let mut out = head;
    out.count(ids.table.len());
    for id in &ids.table {
        out.string(id);
    }
    out.bytes.extend_from_slice(&body.bytes);
    out.bytes
}

fn id_list<'a>(body: &mut Writer, ids: &mut Interner<'a>, list: &'a [String]) {
    body.count(list.len());
    for id in list {
        body.u32(ids.id(id));
    }
}

fn write_titles<'a>(body: &mut Writer, ids: &mut Interner<'a>, map: &'a HashMap<String, Title>) {
    let entries = sorted(map);
    body.count(entries.len());
    for (id, t) in entries {
        body.u32(ids.id(id));
        body.f64(t.half_width_px);
        body.f64(t.top_px);
        body.f64(t.bottom_px);
    }
}

fn write_points<'a>(body: &mut Writer, ids: &mut Interner<'a>, map: &'a HashMap<String, Point>) {
    let entries = sorted(map);
    body.count(entries.len());
    for (id, p) in entries {
        body.u32(ids.id(id));
        body.f64(p.x);
        body.f64(p.y);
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
    Ok(value as u32)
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

/// Refuses a second use of an id where the model allows one: a list that repeated a domain or a
/// capability would multiply the layout's work beyond the body's size. Ids are kept as their table
/// positions, so the check copies no string.
fn first_use(seen: &mut HashSet<usize>, index: usize, read: &Reader<'_>) -> Result<(), WireError> {
    if seen.insert(index) {
        Ok(())
    } else {
        Err(read.refuse("a domain or capability is named twice"))
    }
}

/// Reads a request and the string table it carried. Every count is checked against the bytes
/// left and every id against the table before anything is allocated. O(bytes).
pub fn decode_request(bytes: &[u8]) -> Result<(Request, Vec<String>), WireError> {
    let mut read = Reader::new(bytes);
    if read.u8()? != WIRE_VERSION {
        return Err(read.refuse("another wire version"));
    }
    let number = read.u32()?;
    let tokens = read_tokens(&mut read)?;
    let frame_head = if read.flag()? {
        let area_px = if read.flag()? {
            Some(AreaPx {
                width: read.f64()?,
                height: read.f64()?,
            })
        } else {
            None
        };
        Some((area_px, read.f64()?, read.f64()?))
    } else {
        None
    };

    let string_count = read.count(4)?;
    let mut table = Vec::with_capacity(string_count);
    for _ in 0..string_count {
        table.push(read.string()?);
    }
    let distinct: HashSet<&str> = table.iter().map(String::as_str).collect();
    if distinct.len() != table.len() {
        return Err(read.refuse("the string table names an id twice"));
    }
    drop(distinct);

    let project_id = if read.flag()? {
        Some(read.id(&table)?)
    } else {
        None
    };
    let mut domain_ids = HashSet::new();
    let mut listed_capabilities = HashSet::new();
    let domain_count = read.count(3 * 4)?;
    if domain_count > MAX_DOMAINS {
        return Err(read.refuse("more domains than a map draws"));
    }
    let mut domains = Vec::with_capacity(domain_count);
    for _ in 0..domain_count {
        let (index, id) = read.id_at(&table)?;
        first_use(&mut domain_ids, index, &read)?;
        let mut capability_ids = Vec::new();
        for (index, capability) in read.ids_at(&table)? {
            first_use(&mut listed_capabilities, index, &read)?;
            capability_ids.push(capability);
        }
        domains.push(Domain {
            id,
            capability_ids,
            direct_element_ids: read.ids(&table)?,
        });
    }
    let mut capability_ids = HashSet::new();
    let capability_count = read.count(2 * 4)?;
    let mut capabilities = Vec::with_capacity(capability_count);
    for _ in 0..capability_count {
        let (index, id) = read.id_at(&table)?;
        first_use(&mut capability_ids, index, &read)?;
        capabilities.push(Capability {
            id,
            element_ids: read.ids(&table)?,
        });
    }
    let mut ordered = HashSet::new();
    let mut order = Vec::new();
    for (index, id) in read.ids_at(&table)? {
        first_use(&mut ordered, index, &read)?;
        order.push(id);
    }
    let flow_count = read.count(2 * 4 + 8)?;
    let mut flows = Vec::with_capacity(flow_count);
    for _ in 0..flow_count {
        flows.push(DomainFlow {
            a: read.id(&table)?,
            b: read.id(&table)?,
            total: read.f64()?,
        });
    }
    let dependency_count = read.count(4 * 4)?;
    let mut capability_dependencies = Vec::with_capacity(dependency_count);
    for _ in 0..dependency_count {
        capability_dependencies.push(CapabilityDependency {
            from: read.id(&table)?,
            to: read.id(&table)?,
            from_domain: read.id(&table)?,
            to_domain: read.id(&table)?,
        });
    }
    let orphan_ids = read.ids(&table)?;
    let frame = match frame_head {
        Some((area_px, cap_disc_px, hub_px)) => {
            let titles = read_titles(&mut read, &table)?;
            let compact_titles = if read.flag()? {
                Some(read_titles(&mut read, &table)?)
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
        }
        None => None,
    };
    let pins = if read.flag()? {
        Some(Pins {
            positions: read_points(&mut read, &table)?,
            seeds: read_points(&mut read, &table)?,
            compact_titles: read.flag()?,
            fitted_at: read_fitted(&mut read)?,
        })
    } else {
        None
    };
    read.end()?;
    let request = Request {
        number,
        tokens,
        frame,
        model: DialModel {
            project_id,
            domains,
            capabilities,
            flows,
            capability_dependencies,
            orphan_ids,
        },
        order,
        pins,
    };
    Ok((request, table))
}
