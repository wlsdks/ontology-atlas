//! The Rust layout against the goldens the TypeScript layout wrote (`tools/write-goldens.golden.ts`):
//! the same look within the spec's tolerances, measured in median nearest-neighbour distances of
//! the golden, and the invariants the map relies on.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a missing golden or a bad index should fail the test loudly"
)]

use std::collections::HashMap;
use std::time::Instant;

use map_layout::{
    layout_flat_graph, AreaPx, Capability, CapabilityDependency, DialModel, Domain, DomainFlow,
    FlatLayout, Frame, LayoutTokens, Point, Title,
};
use serde::Deserialize;

/// Criterion 3: displacement in median nearest-neighbour distances.
const MAX_P95: f64 = 0.5;
const MAX_LARGEST: f64 = 3.0;
const MAX_TIMES_FLOOR: f64 = 2.0;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenDomain {
    id: String,
    capability_ids: Vec<String>,
    direct_element_ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenCapability {
    id: String,
    element_ids: Vec<String>,
}

#[derive(Deserialize)]
struct GoldenFlow {
    a: String,
    b: String,
    total: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenDependency {
    from: String,
    to: String,
    from_domain: String,
    to_domain: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenTokens {
    cap_spacing: f64,
    domain_clearance: f64,
    cluster_gap: f64,
    hub_clearance: f64,
    aspect: f64,
    element_pitch: f64,
    element_hole: f64,
    orphan_pitch: f64,
    flow_weight: f64,
    anchor_weight: f64,
    anchor_reach: f64,
    domain_iterations: u32,
    capability_iterations: u32,
    relax_rounds: u32,
    title_drop_px: f64,
    title_half_px: f64,
}

#[derive(Deserialize)]
struct GoldenArea {
    width: f64,
    height: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenFrame {
    area_px: GoldenArea,
    titles: Vec<(String, f64, f64, f64)>,
    compact_titles: Vec<(String, f64, f64, f64)>,
    cap_disc_px: f64,
    hub_px: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenFitted {
    world_per_px: f64,
    member_world_per_px: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenExpected {
    ids: Vec<String>,
    compact_titles: bool,
    fitted_at: GoldenFitted,
    domain_disc_px: f64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GoldenInput {
    project_id: Option<String>,
    domains: Vec<GoldenDomain>,
    capabilities: Vec<GoldenCapability>,
    flows: Vec<GoldenFlow>,
    dependencies: Vec<GoldenDependency>,
    orphan_ids: Vec<String>,
    order: Vec<String>,
    tokens: GoldenTokens,
    frame: GoldenFrame,
    expected: GoldenExpected,
}

struct Case {
    name: &'static str,
    model: DialModel,
    order: Vec<String>,
    tokens: LayoutTokens,
    frame: Frame,
    expected: GoldenExpected,
    golden: Vec<Point>,
    floor: Vec<Point>,
}

/// The goldens, compiled in: a family crate reads no file outside `confined-files`.
fn golden_files(name: &str) -> (&'static str, &'static [u8], &'static [u8]) {
    macro_rules! case {
        ($name:literal) => {
            (
                include_str!(concat!("goldens/", $name, ".json")),
                include_bytes!(concat!("goldens/", $name, ".golden.f32")).as_slice(),
                include_bytes!(concat!("goldens/", $name, ".floor.f32")).as_slice(),
            )
        };
    }
    match name {
        "repo-vault" => case!("repo-vault"),
        "synth-2000" => case!("synth-2000"),
        "synth-20000" => case!("synth-20000"),
        other => panic!("no golden named {other}"),
    }
}

fn read_points(bytes: &[u8]) -> Vec<Point> {
    let (rows, _) = bytes.as_chunks::<8>();
    rows.iter()
        .map(|&[a, b, c, d, e, f, g, h]| Point {
            x: f64::from(f32::from_le_bytes([a, b, c, d])),
            y: f64::from(f32::from_le_bytes([e, f, g, h])),
        })
        .collect()
}

fn titles(rows: Vec<(String, f64, f64, f64)>) -> HashMap<String, Title> {
    rows.into_iter()
        .map(|(id, half_width_px, top_px, bottom_px)| {
            (
                id,
                Title {
                    half_width_px,
                    top_px,
                    bottom_px,
                },
            )
        })
        .collect()
}

fn read_case(name: &'static str) -> Case {
    let (text, golden, floor) = golden_files(name);
    let input: GoldenInput = serde_json::from_str(text).unwrap();
    let t = input.tokens;
    let model = DialModel {
        project_id: input.project_id,
        domains: input
            .domains
            .into_iter()
            .map(|d| Domain {
                id: d.id,
                capability_ids: d.capability_ids,
                direct_element_ids: d.direct_element_ids,
            })
            .collect(),
        capabilities: input
            .capabilities
            .into_iter()
            .map(|c| Capability {
                id: c.id,
                element_ids: c.element_ids,
            })
            .collect(),
        flows: input
            .flows
            .into_iter()
            .map(|f| DomainFlow {
                a: f.a,
                b: f.b,
                total: f.total,
            })
            .collect(),
        capability_dependencies: input
            .dependencies
            .into_iter()
            .map(|d| CapabilityDependency {
                from: d.from,
                to: d.to,
                from_domain: d.from_domain,
                to_domain: d.to_domain,
            })
            .collect(),
        orphan_ids: input.orphan_ids,
    };
    let tokens = LayoutTokens {
        cap_spacing: t.cap_spacing,
        domain_clearance: t.domain_clearance,
        cluster_gap: t.cluster_gap,
        hub_clearance: t.hub_clearance,
        aspect: t.aspect,
        element_pitch: t.element_pitch,
        element_hole: t.element_hole,
        orphan_pitch: t.orphan_pitch,
        flow_weight: t.flow_weight,
        anchor_weight: t.anchor_weight,
        anchor_reach: t.anchor_reach,
        domain_iterations: t.domain_iterations,
        capability_iterations: t.capability_iterations,
        relax_rounds: t.relax_rounds,
        title_drop_px: t.title_drop_px,
        title_half_px: t.title_half_px,
    };
    let f = input.frame;
    let frame = Frame {
        area_px: Some(AreaPx {
            width: f.area_px.width,
            height: f.area_px.height,
        }),
        titles: titles(f.titles),
        compact_titles: Some(titles(f.compact_titles)),
        cap_disc_px: f.cap_disc_px,
        hub_px: f.hub_px,
    };
    Case {
        name,
        model,
        order: input.order,
        tokens,
        frame,
        expected: input.expected,
        golden: read_points(golden),
        floor: read_points(floor),
    }
}

fn run(case: &Case) -> FlatLayout {
    layout_flat_graph(
        &case.model,
        &case.order,
        &case.tokens,
        None,
        Some(&case.frame),
    )
}

fn distance(a: Point, b: Point) -> f64 {
    ((a.x - b.x).powi(2) + (a.y - b.y).powi(2)).sqrt()
}

/// The median distance from each point to its nearest other point. A sweep over x: O(n log n + near pairs).
fn median_nearest_neighbour(points: &[Point]) -> f64 {
    let mut by_x: Vec<Point> = points.to_vec();
    by_x.sort_by(|a, b| a.x.total_cmp(&b.x));
    let mut nearest = vec![f64::INFINITY; by_x.len()];
    for i in 0..by_x.len() {
        for j in i + 1..by_x.len() {
            let dx = by_x[j].x - by_x[i].x;
            if dx >= nearest[i] {
                break;
            }
            let d = distance(by_x[i], by_x[j]);
            nearest[i] = nearest[i].min(d);
            nearest[j] = nearest[j].min(d);
        }
    }
    for i in (0..by_x.len()).rev() {
        for j in (0..i).rev() {
            if by_x[i].x - by_x[j].x >= nearest[i] {
                break;
            }
            nearest[i] = nearest[i].min(distance(by_x[i], by_x[j]));
        }
    }
    nearest.sort_by(f64::total_cmp);
    nearest[nearest.len() / 2]
}

struct Displacement {
    p95: f64,
    largest: f64,
}

fn displacement(golden: &[Point], other: &[Point], unit: f64) -> Displacement {
    let mut moved: Vec<f64> = golden
        .iter()
        .zip(other)
        .map(|(&a, &b)| distance(a, b) / unit)
        .collect();
    moved.sort_by(f64::total_cmp);
    let p95 = moved[((moved.len() as f64 * 0.95).ceil() as usize).saturating_sub(1)];
    Displacement {
        p95,
        largest: *moved.last().unwrap(),
    }
}

fn positions_in_golden_order(case: &Case, layout: &FlatLayout) -> Vec<Point> {
    let ids: Vec<&str> = layout.positions.iter().map(|(id, _)| id.as_str()).collect();
    let expected: Vec<&str> = case.expected.ids.iter().map(String::as_str).collect();
    assert_eq!(
        ids, expected,
        "{}: the layout places other concepts, or in another order",
        case.name
    );
    layout.positions.iter().map(|&(_, p)| p).collect()
}

/// Domains in the order they go round the hub, starting from the first in `order`.
fn angular_order(case: &Case, at: &HashMap<&str, Point>) -> Vec<String> {
    let mut domains: Vec<(f64, &str)> = case
        .model
        .domains
        .iter()
        .map(|d| {
            let p = at[d.id.as_str()];
            (p.y.atan2(p.x), d.id.as_str())
        })
        .collect();
    domains.sort_by(|a, b| a.0.total_cmp(&b.0));
    let ids: Vec<String> = domains.into_iter().map(|(_, id)| id.to_string()).collect();
    let start = ids.iter().position(|id| *id == case.order[0]).unwrap();
    ids[start..].iter().chain(&ids[..start]).cloned().collect()
}

/// Pairs of drawn discs that overlap: domains at the domain disc and capabilities at the largest
/// capability disc, both at the scale the layout was fitted at.
fn overlapping_discs(
    case: &Case,
    layout: &FlatLayout,
    at: &HashMap<&str, Point>,
) -> Vec<(String, String, f64)> {
    let fitted = layout.fitted_at.unwrap();
    let capability_ids: std::collections::HashSet<&str> = case
        .model
        .capabilities
        .iter()
        .map(|c| c.id.as_str())
        .collect();
    let domain_ids: std::collections::HashSet<&str> =
        case.model.domains.iter().map(|d| d.id.as_str()).collect();
    let mut discs: Vec<(&str, Point, f64)> = layout
        .positions
        .iter()
        .map(|(id, _)| (id, at[id.as_str()]))
        .filter_map(|(id, p)| {
            if domain_ids.contains(id.as_str()) {
                Some((
                    id.as_str(),
                    p,
                    case.expected.domain_disc_px * fitted.world_per_px,
                ))
            } else if capability_ids.contains(id.as_str()) {
                Some((
                    id.as_str(),
                    p,
                    case.frame.cap_disc_px * fitted.member_world_per_px,
                ))
            } else {
                None
            }
        })
        .collect();
    discs.sort_by(|a, b| a.1.x.total_cmp(&b.1.x));
    let widest = discs.iter().map(|d| d.2).fold(0.0, f64::max);
    let mut overlaps = Vec::new();
    for i in 0..discs.len() {
        for j in i + 1..discs.len() {
            if discs[j].1.x - discs[i].1.x > 2.0 * widest {
                break;
            }
            let gap = distance(discs[i].1, discs[j].1) - discs[i].2 - discs[j].2;
            if gap < -1e-6 {
                overlaps.push((discs[i].0.to_string(), discs[j].0.to_string(), gap));
            }
        }
    }
    overlaps
}

/// Pairs of cluster footprints, the discs the layout separates, that overlap each other or the hub.
fn overlapping_footprints(case: &Case, layout: &FlatLayout, at: &HashMap<&str, Point>) -> usize {
    let hub = case
        .model
        .project_id
        .as_ref()
        .map(|_| (Point { x: 0.0, y: 0.0 }, case.tokens.hub_clearance));
    let discs: Vec<(Point, f64)> = layout
        .clusters
        .iter()
        .map(|c| (at[c.domain_id.as_str()], c.footprint))
        .chain(hub)
        .collect();
    let mut count = 0;
    for i in 0..discs.len() {
        for j in i + 1..discs.len() {
            if distance(discs[i].0, discs[j].0) < (discs[i].1 + discs[j].1) * (1.0 - 1e-6) {
                count += 1;
            }
        }
    }
    count
}

/// Capabilities whose centre lies inside a domain's title block (at the member scale the fit kept
/// them clear at) or inside the hub's block.
fn members_in_blocks(
    case: &Case,
    layout: &FlatLayout,
    at_of: &HashMap<&str, Point>,
) -> Vec<String> {
    let fitted = layout.fitted_at.unwrap();
    let blocks = if layout.compact_titles {
        case.frame.compact_titles.as_ref().unwrap()
    } else {
        &case.frame.titles
    };
    let hub_reach = case.frame.hub_px * fitted.world_per_px;
    let mut inside = Vec::new();
    for cluster in &layout.clusters {
        let title = blocks[&cluster.domain_id];
        let s = fitted.member_world_per_px;
        let centre = at_of[cluster.domain_id.as_str()];
        for item in cluster.items.iter().filter(|it| !it.direct) {
            let at = at_of[item.id.as_str()];
            let (x, y) = (at.x - centre.x, at.y - centre.y);
            let in_title = x > -title.half_width_px * s
                && x < title.half_width_px * s
                && y > title.top_px * s
                && y < title.bottom_px * s;
            let in_hub =
                case.model.project_id.is_some() && (at.x * at.x + at.y * at.y).sqrt() < hub_reach;
            if in_title || in_hub {
                inside.push(item.id.clone());
            }
        }
    }
    inside
}

fn check_case(name: &'static str) {
    let case = read_case(name);
    let layout = run(&case);
    let rust = positions_in_golden_order(&case, &layout);
    let unit = median_nearest_neighbour(&case.golden);
    let moved = displacement(&case.golden, &rust, unit);
    let floor = displacement(&case.golden, &case.floor, unit);
    println!(
        "{name}: {} concepts, median nearest neighbour {unit:.3}; displacement p95 {:.6}, largest {:.6}; noise floor p95 {:.6}, largest {:.6}",
        rust.len(),
        moved.p95,
        moved.largest,
        floor.p95,
        floor.largest
    );
    assert!(
        moved.p95 <= MAX_P95,
        "{name}: p95 displacement {} over {MAX_P95}",
        moved.p95
    );
    assert!(
        moved.largest <= MAX_LARGEST,
        "{name}: largest displacement {} over {MAX_LARGEST}",
        moved.largest
    );
    assert!(
        moved.p95 <= MAX_TIMES_FLOOR * floor.p95,
        "{name}: p95 {} over twice the floor's {}",
        moved.p95,
        floor.p95
    );
    assert!(
        moved.largest <= MAX_TIMES_FLOOR * floor.largest,
        "{name}: largest {} over twice the floor's {}",
        moved.largest,
        floor.largest
    );
    assert_eq!(
        layout.compact_titles, case.expected.compact_titles,
        "{name}: the fit chose other titles"
    );
    let fitted = layout.fitted_at.unwrap();
    let scale_drift = (fitted.world_per_px / case.expected.fitted_at.world_per_px - 1.0).abs();
    let member_drift =
        (fitted.member_world_per_px / case.expected.fitted_at.member_world_per_px - 1.0).abs();
    assert!(
        scale_drift < 1e-3 && member_drift < 1e-3,
        "{name}: fitted at {fitted:?}"
    );

    let rust_at: HashMap<&str, Point> = layout
        .positions
        .iter()
        .map(|(id, p)| (id.as_str(), *p))
        .collect();
    let golden_at: HashMap<&str, Point> = case
        .expected
        .ids
        .iter()
        .map(String::as_str)
        .zip(case.golden.iter().copied())
        .collect();
    let overlaps = overlapping_discs(&case, &layout, &rust_at);
    let golden_overlaps = overlapping_discs(&case, &layout, &golden_at);
    let inside = members_in_blocks(&case, &layout, &rust_at);
    let golden_inside = members_in_blocks(&case, &layout, &golden_at);
    let footprints = overlapping_footprints(&case, &layout, &rust_at);
    println!(
        "{name}: cluster footprints overlapping {footprints} (TypeScript {})",
        overlapping_footprints(&case, &layout, &golden_at)
    );
    assert_eq!(footprints, 0, "{name}: cluster footprints overlap");
    println!(
        "{name}: drawn discs overlapping at the fitted scale {} (TypeScript {}); members inside a title or hub block {} (TypeScript {})",
        overlaps.len(),
        golden_overlaps.len(),
        inside.len(),
        golden_inside.len()
    );
    assert!(
        overlaps.len() <= golden_overlaps.len(),
        "{name}: {} discs overlap, first {:?}",
        overlaps.len(),
        overlaps.first()
    );
    assert!(
        inside.len() <= golden_inside.len(),
        "{name}: {} members inside a title or hub block, first {:?}",
        inside.len(),
        inside.first()
    );
    assert_eq!(
        angular_order(&case, &rust_at),
        angular_order(&case, &golden_at),
        "{name}: domains go round the hub in another order"
    );
}

#[test]
fn this_repository_vault_settles_as_the_typescript_layout_did() {
    check_case("repo-vault");
}

#[test]
fn a_synthetic_2000_note_vault_settles_as_the_typescript_layout_did() {
    check_case("synth-2000");
}

#[test]
fn a_synthetic_20000_note_vault_settles_as_the_typescript_layout_did() {
    check_case("synth-20000");
}

fn bytes_of(layout: &FlatLayout) -> Vec<u8> {
    let mut out = Vec::new();
    for (id, p) in &layout.positions {
        out.extend_from_slice(id.as_bytes());
        out.extend_from_slice(&p.x.to_le_bytes());
        out.extend_from_slice(&p.y.to_le_bytes());
    }
    for c in &layout.clusters {
        out.extend_from_slice(&c.footprint.to_le_bytes());
    }
    out
}

#[test]
fn the_same_input_gives_the_same_bytes_every_run() {
    let case = read_case("synth-2000");
    assert_eq!(bytes_of(&run(&case)), bytes_of(&run(&case)));
}

/// Release-build timings beside the TypeScript layout's: `cargo test --release -p map-layout --
/// --ignored --nocapture`.
#[test]
#[ignore = "a measurement, run in a release build"]
fn reports_the_layout_time_per_golden() {
    for name in ["repo-vault", "synth-2000", "synth-20000"] {
        let case = read_case(name);
        let mut times: Vec<f64> = (0..3)
            .map(|_| {
                let started = Instant::now();
                std::hint::black_box(run(&case));
                started.elapsed().as_secs_f64() * 1000.0
            })
            .collect();
        times.sort_by(f64::total_cmp);
        println!(
            "{name}: {} concepts, {:.1} ms median of 3 (single thread)",
            case.golden.len(),
            times[1]
        );
    }
}
