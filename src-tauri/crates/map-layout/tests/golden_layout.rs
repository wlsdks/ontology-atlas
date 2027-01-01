//! The Rust layout against the goldens the TypeScript layout wrote at commit `WRITTEN_AT`: the
//! same look within the spec's tolerances and a tighter one, measured in median nearest-neighbour
//! distances of the golden, the invariants the map relies on, and the bits of every position held
//! by a stored digest. Each case also proves from its own input that it reaches the path it is
//! named for. The writer, `src-tauri/crates/map-layout/tools/write-goldens.golden.ts`, is in Git
//! history at `20a1f0b1a74ee788d6b33f983d24411a0aefe86b`.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a missing golden or a bad index should fail the test loudly"
)]

use std::collections::{HashMap, HashSet};

use map_layout::{FlatLayout, Point, Title, layout_flat_graph};

mod golden_input;

use golden_input::{CASES, Case, GoldenAsked, asked_of, read_case};

/// The commit whose unchanged `flat-graph/{layout,separate,seed}.ts` wrote every golden.
const WRITTEN_AT: &str = "442c642e720c803d0dec56f99e7b04b4de8d83ae";

/// Criterion 3: displacement in median nearest-neighbour distances.
const MAX_P95: f64 = 0.5;
const MAX_LARGEST: f64 = 3.0;
const MAX_TIMES_FLOOR: f64 = 2.0;
/// The tighter bound every golden holds on top of criterion 3. A golden that misses it is a
/// divergence to find, never a bound to loosen.
const TIGHT_P95: f64 = 0.001;
const TIGHT_LARGEST: f64 = 0.01;

/// The layout pool's largest size.
const POOL_THREADS: usize = 16;

/// The crate's own thresholds, restated so a case can prove from its input which path it takes:
/// `BARNES_HUT_BODIES` (`force_atlas2.rs`), `NEIGHBOUR_LIST_FROM` (`separate.rs`) and
/// `FULL_ITERATION_BODIES` (`cluster.rs`).
const BARNES_HUT_BODIES: usize = 800;
const NEIGHBOUR_LIST_FROM: usize = 96;
const FULL_ITERATION_BODIES: usize = 64;
/// A cluster's fixed bodies: the domain and its title's two halves.
const CLUSTER_FIXED_BODIES: usize = 3;
const MIN_ASPECT: f64 = 0.6;
const MAX_ASPECT: f64 = 2.6;

fn run_on(case: &Case, threads: usize) -> FlatLayout {
    layout_flat_graph(
        &case.model,
        &case.order,
        &case.tokens,
        case.pins.as_ref(),
        case.frame.as_ref(),
        threads,
    )
}

fn distance(a: Point, b: Point) -> f64 {
    ((a.x - b.x).powi(2) + (a.y - b.y).powi(2)).sqrt()
}

#[expect(
    clippy::cast_possible_truncation,
    reason = "the golden and a wire reply hold single floats"
)]
fn single(number: f64) -> f32 {
    number as f32
}

/// A point at the golden's precision: the TypeScript writer stored every position as `f32`.
fn as_stored(p: Point) -> Point {
    Point {
        x: f64::from(single(p.x)),
        y: f64::from(single(p.y)),
    }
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
    let p95 = moved[(moved.len() * 95).div_ceil(100).saturating_sub(1)];
    Displacement {
        p95,
        largest: *moved.last().unwrap(),
    }
}

/// FNV-1a over the bits of every position in placement order, x before y.
fn digest(bits: impl Iterator<Item = u64>) -> u64 {
    bits.fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
        (h ^ b).wrapping_mul(0x100_0000_01b3)
    })
}

fn digest_f64(layout: &FlatLayout) -> u64 {
    digest(
        layout
            .positions
            .iter()
            .flat_map(|(_, p)| [p.x.to_bits(), p.y.to_bits()]),
    )
}

/// The same digest over positions narrowed to `f32`, the precision a wire reply carries.
fn digest_f32(layout: &FlatLayout) -> u64 {
    digest(layout.positions.iter().flat_map(|(_, p)| {
        [
            u64::from(single(p.x).to_bits()),
            u64::from(single(p.y).to_bits()),
        ]
    }))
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

/// Domains in the order they go round the origin, starting from the first in `order`.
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
    let Some(start) = ids.iter().position(|id| *id == case.order[0]) else {
        return ids;
    };
    ids[start..].iter().chain(&ids[..start]).cloned().collect()
}

fn cap_disc_px(case: &Case) -> f64 {
    case.frame.as_ref().map_or(0.0, |f| f.cap_disc_px)
}

/// Pairs of drawn discs that overlap: domains at the domain disc and capabilities at the largest
/// capability disc, both at the scale the layout was fitted at.
fn overlapping_discs(
    case: &Case,
    layout: &FlatLayout,
    at: &HashMap<&str, Point>,
) -> Vec<(String, String, f64)> {
    let fitted = layout.fitted_at.unwrap();
    let capability_ids: HashSet<&str> = case
        .model
        .capabilities
        .iter()
        .map(|c| c.id.as_str())
        .collect();
    let domain_ids: HashSet<&str> = case.model.domains.iter().map(|d| d.id.as_str()).collect();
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
                    cap_disc_px(case) * fitted.member_world_per_px,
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

/// The title block a domain keeps clear: the frame's, or the layout's fallback without one.
fn title_block(case: &Case, layout: &FlatLayout, domain_id: &str) -> Title {
    let Some(frame) = case.frame.as_ref() else {
        let t = &case.tokens;
        return Title {
            half_width_px: t.title_half_px,
            top_px: t.title_drop_px - t.title_half_px / 2.0,
            bottom_px: t.title_drop_px + t.title_half_px / 2.0,
        };
    };
    let blocks = if layout.compact_titles {
        frame.compact_titles.as_ref().unwrap()
    } else {
        &frame.titles
    };
    blocks[domain_id]
}

/// Capabilities whose centre lies inside a domain's title block (at the member scale the fit kept
/// them clear at) or inside the hub's block.
fn members_in_blocks(
    case: &Case,
    layout: &FlatLayout,
    at_of: &HashMap<&str, Point>,
) -> Vec<String> {
    let fitted = layout.fitted_at.unwrap();
    let hub_reach = case.frame.as_ref().map_or(0.0, |f| f.hub_px) * fitted.world_per_px;
    let mut inside = Vec::new();
    for cluster in &layout.clusters {
        let title = title_block(case, layout, &cluster.domain_id);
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

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn check_case(name: &'static str) {
    let case = read_case(name);
    assert_eq!(
        case.written_at, WRITTEN_AT,
        "{name}: written at another commit"
    );
    let layout = run_on(&case, POOL_THREADS);
    let unrounded = positions_in_golden_order(&case, &layout);
    let rust: Vec<Point> = unrounded.iter().copied().map(as_stored).collect();
    let unit = median_nearest_neighbour(&case.golden);
    assert!(
        unit.is_finite() && unit > 0.0,
        "{name}: no nearest-neighbour unit"
    );
    let moved = displacement(&case.golden, &rust, unit);
    let floor = displacement(&case.golden, &case.floor, unit);
    let before_storing = displacement(&case.golden, &unrounded, unit);
    let (f64_bits, f32_bits) = (digest_f64(&layout), digest_f32(&layout));
    println!(
        "{name}: {} concepts, median nearest neighbour {unit:.3}; displacement p95 {:.3e}, largest {:.3e} ({:.3e} before narrowing to the golden's f32); noise floor p95 {:.6}, largest {:.6}; digest f64 {f64_bits:016x} f32 {f32_bits:016x}",
        rust.len(),
        moved.p95,
        moved.largest,
        before_storing.largest,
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
        moved.p95 <= TIGHT_P95,
        "{name}: p95 displacement {} over {TIGHT_P95}",
        moved.p95
    );
    assert!(
        moved.largest <= TIGHT_LARGEST,
        "{name}: largest displacement {} over {TIGHT_LARGEST}",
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
    let expected = case.expected.fitted_at;
    let scale_drift = (fitted.world_per_px / expected.world_per_px - 1.0).abs();
    let member_drift = (fitted.member_world_per_px / expected.member_world_per_px - 1.0).abs();
    assert!(
        scale_drift < 1e-3 && member_drift < 1e-3,
        "{name}: fitted at {fitted:?}"
    );
    assert_eq!(
        (fitted.area_width_px, fitted.area_height_px),
        (expected.area_width_px, expected.area_height_px),
        "{name}: fitted to another area"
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
        "{name}: domains go round in another order"
    );
    assert_eq!(
        (f64_bits, f32_bits),
        (case.digest_f64, case.digest_f32),
        "{name}: the positions' bits differ from the digests stored beside the golden"
    );
}

/// The other domains a domain's flows name: its cluster's far anchors.
fn partner_count(case: &Case, domain_id: &str) -> usize {
    case.model
        .flows
        .iter()
        .filter_map(|f| {
            if f.a == domain_id {
                Some(f.b.as_str())
            } else if f.b == domain_id {
                Some(f.a.as_str())
            } else {
                None
            }
        })
        .collect::<HashSet<_>>()
        .len()
}

/// A domain's items: its capabilities, and one more for its direct elements.
fn item_count(case: &Case, domain_id: &str) -> usize {
    let d = case
        .model
        .domains
        .iter()
        .find(|d| d.id == domain_id)
        .unwrap();
    d.capability_ids.len() + usize::from(!d.direct_element_ids.is_empty())
}

/// The bodies a domain's cluster runs ForceAtlas2 over: fixed bodies, items and far anchors.
fn force_bodies(case: &Case, domain_id: &str) -> usize {
    CLUSTER_FIXED_BODIES + item_count(case, domain_id) + partner_count(case, domain_id)
}

/// The bodies a cluster's separation pushes apart: everything but the far anchors.
fn separated_bodies(case: &Case, domain_id: &str) -> usize {
    CLUSTER_FIXED_BODIES + item_count(case, domain_id)
}

/// The iterations a cluster of this many bodies gets before the one-pass floor is applied.
fn unclamped_iterations(iterations: u32, bodies: usize) -> f64 {
    let count = |of: usize| f64::from(u32::try_from(of).unwrap());
    let ratio = count(FULL_ITERATION_BODIES) / count(bodies);
    (f64::from(iterations) * ratio * ratio + 0.5).floor()
}

fn aspect_of(case: &Case) -> f64 {
    let area = case.frame.as_ref().unwrap().area_px.unwrap();
    area.width / area.height
}

fn every_id(case: &Case) -> Vec<&str> {
    case.expected.ids.iter().map(String::as_str).collect()
}

#[test]
fn every_golden_was_written_at_one_commit_by_the_unchanged_typescript_layout() {
    for name in CASES {
        assert_eq!(read_case(name).written_at, WRITTEN_AT, "{name}");
    }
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

#[test]
fn a_narrow_stage_inside_the_aspect_clamps_settles_as_the_typescript_layout_did() {
    let case = read_case("repo-vault-390x492");
    assert!((MIN_ASPECT..=MAX_ASPECT).contains(&aspect_of(&case)));
    check_case("repo-vault-390x492");
}

#[test]
fn a_portrait_area_below_the_aspect_floor_settles_as_the_typescript_layout_did() {
    let case = read_case("repo-vault-390x844");
    assert!(
        aspect_of(&case) < MIN_ASPECT,
        "the area must hit the 0.6 clamp"
    );
    check_case("repo-vault-390x844");
}

#[test]
fn a_wide_area_above_the_aspect_ceiling_settles_as_the_typescript_layout_did() {
    let case = read_case("repo-vault-2600x700");
    assert!(
        aspect_of(&case) > MAX_ASPECT,
        "the area must hit the 2.6 clamp"
    );
    check_case("repo-vault-2600x700");
}

#[test]
fn a_layout_with_no_frame_settles_as_the_typescript_layout_did() {
    let case = read_case("repo-vault-no-frame");
    assert!(case.frame.is_none() && case.pins.is_none());
    check_case("repo-vault-no-frame");
}

#[test]
fn a_changed_domain_entering_as_a_seed_among_pins_settles_as_the_typescript_layout_did() {
    let case = read_case("pinned-seeded");
    let pins = case.pins.as_ref().unwrap();
    assert_eq!(
        pins.seeds.len(),
        1,
        "exactly one domain re-enters as a seed"
    );
    let seeded = pins.seeds.keys().next().unwrap();
    assert!(!pins.positions.contains_key(seeded));
    assert!(
        case.model
            .domains
            .iter()
            .filter(|d| &d.id != seeded)
            .all(|d| pins.positions.contains_key(&d.id)),
        "every other domain is pinned"
    );
    assert!(
        pins.fitted_at.is_none(),
        "a changed folder fits again, it does not refit"
    );
    check_case("pinned-seeded");
}

#[test]
fn an_unchanged_rebuild_refits_at_the_remembered_scales_as_the_typescript_layout_did() {
    let case = read_case("pinned-refit");
    let pins = case.pins.as_ref().unwrap();
    let fitted = pins.fitted_at.unwrap();
    let area = case.frame.as_ref().unwrap().area_px.unwrap();
    assert!(pins.seeds.is_empty());
    assert!(
        case.model
            .domains
            .iter()
            .all(|d| pins.positions.contains_key(&d.id))
    );
    assert_eq!(
        (fitted.area_width_px, fitted.area_height_px),
        (Some(area.width), Some(area.height)),
        "the remembered scales were fitted to this area, so the layout places once at them"
    );
    check_case("pinned-refit");
}

#[test]
fn the_same_pins_in_another_area_fit_again_as_the_typescript_layout_did() {
    let case = read_case("pinned-other-area");
    let pins = case.pins.as_ref().unwrap();
    let fitted = pins.fitted_at.unwrap();
    let area = case.frame.as_ref().unwrap().area_px.unwrap();
    assert!(pins.seeds.is_empty() && !pins.positions.is_empty());
    assert_ne!(
        (fitted.area_width_px, fitted.area_height_px),
        (Some(area.width), Some(area.height)),
        "the remembered scales belong to another area, so the pinned layout fits again"
    );
    check_case("pinned-other-area");
}

#[test]
fn one_domain_past_barnes_hut_the_neighbour_list_and_the_one_pass_cut_settles_as_the_typescript_layout_did()
 {
    let case = read_case("one-wide-domain");
    let widest = case
        .model
        .domains
        .iter()
        .max_by_key(|d| force_bodies(&case, &d.id))
        .unwrap();
    let bodies = force_bodies(&case, &widest.id);
    assert!(bodies >= BARNES_HUT_BODIES, "{bodies} bodies run exact");
    assert!(separated_bodies(&case, &widest.id) >= NEIGHBOUR_LIST_FROM);
    assert_eq!(
        unclamped_iterations(case.tokens.capability_iterations, bodies),
        0.0,
        "the budget must round to zero, so the one-pass floor decides"
    );
    check_case("one-wide-domain");
}

#[test]
fn one_hundred_twenty_domains_separate_by_neighbour_list_as_the_typescript_layout_did() {
    let case = read_case("domains-120");
    let spread = case.model.domains.len() + usize::from(case.model.project_id.is_some());
    assert!(spread >= NEIGHBOUR_LIST_FROM, "{spread} domain bodies");
    check_case("domains-120");
}

#[test]
fn a_folder_with_no_project_and_unplaced_concepts_settles_as_the_typescript_layout_did() {
    let case = read_case("no-project-orphans");
    assert!(case.model.project_id.is_none());
    assert!(!case.model.orphan_ids.is_empty());
    assert!(
        case.model
            .domains
            .iter()
            .any(|d| d.capability_ids.is_empty() && !d.direct_element_ids.is_empty())
    );
    check_case("no-project-orphans");
}

/// UTF-16 code units: the order JavaScript's `<` sorts strings in.
fn utf16(id: &str) -> Vec<u16> {
    id.encode_utf16().collect()
}

#[test]
fn ids_where_utf16_and_utf8_order_part_settle_as_the_typescript_layout_did() {
    let case = read_case("non-ascii-ids");
    let ids = every_id(&case);
    let parted = ids.iter().any(|a| {
        ids.iter()
            .any(|b| (a.as_bytes() < b.as_bytes()) != (utf16(a) < utf16(b)))
    });
    assert!(parted, "no two ids sort differently by UTF-16 and by UTF-8");
    assert!(
        ids.iter()
            .any(|id| id.chars().any(|c| ('\u{AC00}'..='\u{D7A3}').contains(&c)))
    );
    assert!(ids.iter().any(|id| id.chars().any(|c| c > '\u{FFFF}')));
    check_case("non-ascii-ids");
}

#[test]
fn a_project_with_no_domain_settles_as_the_typescript_layout_did() {
    let case = read_case("zero-domains");
    assert!(case.model.domains.is_empty() && !case.model.orphan_ids.is_empty());
    check_case("zero-domains");
}

#[test]
fn one_empty_domain_settles_as_the_typescript_layout_did() {
    let case = read_case("one-empty-domain");
    let [domain] = case.model.domains.as_slice() else {
        panic!("one domain expected");
    };
    assert!(domain.capability_ids.is_empty() && domain.direct_element_ids.is_empty());
    check_case("one-empty-domain");
}

#[test]
fn the_same_input_gives_the_same_bytes_every_run_and_on_one_or_sixteen_threads() {
    for name in ["synth-2000", "one-wide-domain"] {
        let case = read_case(name);
        let once = run_on(&case, 1);
        assert_eq!(digest_f64(&once), case.digest_f64, "{name} on one thread");
        assert_eq!(digest_f64(&run_on(&case, 1)), case.digest_f64, "{name}");
        assert_eq!(
            digest_f64(&run_on(&case, POOL_THREADS)),
            case.digest_f64,
            "{name} on {POOL_THREADS} threads"
        );
        let footprints: Vec<u64> = once
            .clusters
            .iter()
            .map(|c| c.footprint.to_bits())
            .collect();
        let again: Vec<u64> = run_on(&case, POOL_THREADS)
            .clusters
            .iter()
            .map(|c| c.footprint.to_bits())
            .collect();
        assert_eq!(footprints, again, "{name}: cluster footprints");
    }
}

/// The storefront sample at four window sizes of the retired website map: what its writer asked
/// and the reply the retired TypeScript layout gave in Node
/// (`tests/fixtures/flat-layout-sample-frames/`), kept as this test's fixed reference.
macro_rules! sample_frame {
    ($name:literal) => {
        (
            $name,
            include_str!(concat!(
                "../../../../tests/fixtures/flat-layout-sample-frames/",
                $name,
                ".json"
            )),
        )
    };
}

#[derive(serde::Deserialize)]
struct SampleFrame {
    asked: GoldenAsked,
    typescript: SampleReply,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SampleReply {
    compact_titles: bool,
    fitted_at: SampleFitted,
    positions: Vec<(String, f64, f64)>,
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct SampleFitted {
    world_per_px: f64,
    member_world_per_px: f64,
}

/// One sample frame laid out, against the TypeScript reply at
/// the tight bound, in median nearest-neighbour distances of the TypeScript picture.
fn check_sample_frame((name, frame): (&str, &str)) {
    let SampleFrame { asked, typescript } = serde_json::from_str(frame).unwrap();
    let asked = asked_of(asked);
    let layout = layout_flat_graph(
        &asked.model,
        &asked.order,
        &asked.tokens,
        asked.pins.as_ref(),
        asked.frame.as_ref(),
        POOL_THREADS,
    );
    let ids: Vec<&str> = layout.positions.iter().map(|(id, _)| id.as_str()).collect();
    let expected: Vec<&str> = typescript
        .positions
        .iter()
        .map(|(id, _, _)| id.as_str())
        .collect();
    assert_eq!(ids, expected, "{name}: other concepts, or another order");
    let golden: Vec<Point> = typescript
        .positions
        .iter()
        .map(|&(_, x, y)| Point { x, y })
        .collect();
    let rust: Vec<Point> = layout.positions.iter().map(|&(_, p)| p).collect();
    let unit = median_nearest_neighbour(&golden);
    let moved = displacement(&golden, &rust, unit);
    let fitted = layout.fitted_at.unwrap();
    println!(
        "{name}: {} concepts, fitted at {} / {} (TypeScript {} / {}), compact titles {}; displacement p95 {:.3e}, largest {:.3e}",
        rust.len(),
        fitted.world_per_px,
        fitted.member_world_per_px,
        typescript.fitted_at.world_per_px,
        typescript.fitted_at.member_world_per_px,
        layout.compact_titles,
        moved.p95,
        moved.largest
    );
    assert_eq!(
        layout.compact_titles, typescript.compact_titles,
        "{name}: the fit chose other titles"
    );
    assert!(
        moved.p95 <= TIGHT_P95,
        "{name}: p95 displacement {} over {TIGHT_P95}",
        moved.p95
    );
    assert!(
        moved.largest <= TIGHT_LARGEST,
        "{name}: largest displacement {} over {TIGHT_LARGEST}",
        moved.largest
    );
}

#[test]
fn the_sample_at_1366x768_settles_as_the_typescript_layout_did() {
    check_sample_frame(sample_frame!("en-1366x768"));
}

#[test]
fn the_sample_at_1024x768_settles_as_the_typescript_layout_did() {
    check_sample_frame(sample_frame!("en-1024x768"));
}

#[test]
fn the_sample_at_1470x956_settles_as_the_typescript_layout_did() {
    check_sample_frame(sample_frame!("en-1470x956"));
}

#[test]
fn the_sample_at_768x1024_settles_as_the_typescript_layout_did() {
    check_sample_frame(sample_frame!("en-768x1024"));
}
