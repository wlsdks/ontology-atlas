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

use map_layout::{layout_flat_graph, FlatLayout, Point};

mod golden_input;

use golden_input::{read_case, Case};

/// Criterion 3: displacement in median nearest-neighbour distances.
const MAX_P95: f64 = 0.5;
const MAX_LARGEST: f64 = 3.0;
const MAX_TIMES_FLOOR: f64 = 2.0;

/// The layout pool's largest size.
const POOL_THREADS: usize = 6;

fn run(case: &Case) -> FlatLayout {
    run_on(case, POOL_THREADS)
}

fn run_on(case: &Case, threads: usize) -> FlatLayout {
    layout_flat_graph(
        &case.model,
        &case.order,
        &case.tokens,
        None,
        Some(&case.frame),
        threads,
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
fn the_same_input_gives_the_same_bytes_every_run_and_on_one_or_six_threads() {
    let case = read_case("synth-2000");
    let once = bytes_of(&run_on(&case, 1));
    assert_eq!(once, bytes_of(&run_on(&case, 1)));
    assert_eq!(once, bytes_of(&run_on(&case, POOL_THREADS)));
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
            "{name}: {} concepts, {:.1} ms median of 3 on {POOL_THREADS} threads",
            case.golden.len(),
            times[1]
        );
    }
}
