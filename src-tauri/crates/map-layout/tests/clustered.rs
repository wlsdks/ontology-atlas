//! The organization map's clustered layout against the plan's acceptance criteria 1 and 2
//! (`docs/specs/2026-12-04-organization-map.md`): the same positions whatever order the documents
//! arrive in, held positions kept exactly, homes that read as clusters, and no two bodies closer
//! than their radii.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad index should fail the test loudly"
)]

use std::collections::HashMap;

use map_layout::{
    layout_clustered_graph, ClusteredBody, ClusteredInput, ClusteredLayout, ClusteredLink, Point,
};

/// A folder of `documents` documents in `homes` homes: a unit per home, the rest each in a home
/// drawn by a fixed xorshift and linked to its unit or to another document, one link in six
/// crossing to another home.
fn folder(documents: usize, homes: usize) -> ClusteredInput {
    let mut state: u64 = 0x2545_f491_4f6c_dd1d;
    let mut next = move |below: usize| {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state % below as u64) as usize
    };
    let unit = |home: usize| format!("organization/units/u{home:02}");
    let mut bodies: Vec<ClusteredBody> = (0..homes)
        .map(|home| ClusteredBody {
            id: unit(home),
            home: Some(unit(home)),
            radius: 20.0,
        })
        .collect();
    let mut links = Vec::new();
    let mut members: Vec<Vec<String>> = (0..homes).map(|home| vec![unit(home)]).collect();
    for at in 0..documents - homes {
        let home = next(homes);
        let id = format!("organization/work/d{at:03}");
        let across = next(6) == 0;
        let to_home = if across { next(homes) } else { home };
        let candidates = &members[to_home];
        links.push(ClusteredLink {
            from: id.clone(),
            to: candidates[next(candidates.len())].clone(),
        });
        members[home].push(id.clone());
        bodies.push(ClusteredBody {
            id,
            home: Some(unit(home)),
            radius: 14.0 + next(3) as f64 * 3.0,
        });
    }
    ClusteredInput {
        bodies,
        links,
        held: HashMap::new(),
    }
}

fn distance(a: Point, b: Point) -> f64 {
    ((a.x - b.x).powi(2) + (a.y - b.y).powi(2)).sqrt()
}

fn positions(layout: &ClusteredLayout) -> HashMap<&str, Point> {
    layout
        .positions
        .iter()
        .map(|(id, at)| (id.as_str(), *at))
        .collect()
}

fn assert_no_overlap(input: &ClusteredInput, layout: &ClusteredLayout) {
    let at = positions(layout);
    for (index, a) in input.bodies.iter().enumerate() {
        for b in input.bodies.iter().skip(index + 1) {
            let gap = distance(at[a.id.as_str()], at[b.id.as_str()]) - a.radius - b.radius;
            assert!(gap >= -1e-6, "{} and {} overlap by {}", a.id, b.id, -gap);
        }
    }
}

#[test]
fn the_same_documents_in_any_order_give_the_same_positions() {
    let input = folder(80, 8);
    let first = layout_clustered_graph(&input);
    let mut shuffled = input.clone();
    shuffled.bodies.reverse();
    shuffled.bodies.rotate_left(17);
    shuffled.links.reverse();
    assert_eq!(layout_clustered_graph(&shuffled), first);
}

#[test]
fn with_every_shown_position_held_one_new_document_moves_none_of_them() {
    let input = folder(80, 8);
    let shown = layout_clustered_graph(&input);
    let mut grown = input.clone();
    grown.held = shown.positions.iter().cloned().collect();
    grown.bodies.push(ClusteredBody {
        id: "organization/work/new".to_string(),
        home: Some("organization/units/u03".to_string()),
        radius: 14.0,
    });
    grown.links.push(ClusteredLink {
        from: "organization/work/new".to_string(),
        to: "organization/units/u03".to_string(),
    });
    let after = layout_clustered_graph(&grown);
    let after_at = positions(&after);
    for (id, at) in &shown.positions {
        assert_eq!(after_at[id.as_str()], *at, "{id} moved");
    }
    assert_no_overlap(&grown, &after);
    let new = after_at["organization/work/new"];
    let unit = after_at["organization/units/u03"];
    let nearest_unit = (0..8)
        .map(|home| format!("organization/units/u{home:02}"))
        .min_by(|a, b| {
            distance(new, after_at[a.as_str()]).total_cmp(&distance(new, after_at[b.as_str()]))
        })
        .unwrap();
    assert_eq!(
        nearest_unit,
        "organization/units/u03",
        "the new document sits {} from its unit",
        distance(new, unit)
    );
}

#[test]
fn a_held_body_pushes_the_others_and_a_held_id_that_is_no_body_changes_nothing() {
    let input = folder(30, 3);
    let free = layout_clustered_graph(&input);
    let mut holding = input.clone();
    holding.held.insert(
        "organization/units/u00".to_string(),
        Point { x: 0.0, y: 0.0 },
    );
    let held = layout_clustered_graph(&holding);
    assert_ne!(held, free);
    assert_no_overlap(&holding, &held);
    let mut stray = input.clone();
    stray.held.insert(
        "organization/units/gone".to_string(),
        Point { x: 5.0, y: 5.0 },
    );
    assert_eq!(layout_clustered_graph(&stray), free);
}

#[test]
fn in_500_documents_and_40_homes_each_homes_centre_is_nearer_its_own_members_than_any_others() {
    let input = folder(500, 40);
    let layout = layout_clustered_graph(&input);
    assert_no_overlap(&input, &layout);
    let at = positions(&layout);
    let mut members: HashMap<&str, Vec<Point>> = HashMap::new();
    for body in &input.bodies {
        members
            .entry(body.home.as_deref().unwrap())
            .or_default()
            .push(at[body.id.as_str()]);
    }
    let centre: HashMap<&str, Point> = members
        .iter()
        .map(|(home, points)| {
            let count = points.len() as f64;
            (
                *home,
                Point {
                    x: points.iter().map(|p| p.x).sum::<f64>() / count,
                    y: points.iter().map(|p| p.y).sum::<f64>() / count,
                },
            )
        })
        .collect();
    let mean_distance = |from: Point, points: &[Point]| {
        points.iter().map(|p| distance(from, *p)).sum::<f64>() / points.len() as f64
    };
    for (home, home_centre) in &centre {
        let own = mean_distance(*home_centre, &members[home]);
        for (other, other_members) in &members {
            let theirs = mean_distance(*home_centre, other_members);
            assert!(
                other == home || own < theirs,
                "{home}'s centre is {own} from its own members and {theirs} from {other}'s"
            );
        }
    }
}

fn body(id: &str, home: Option<&str>, radius: f64) -> ClusteredBody {
    ClusteredBody {
        id: id.to_string(),
        home: home.map(str::to_string),
        radius,
    }
}

fn link(from: &str, to: &str) -> ClusteredLink {
    ClusteredLink {
        from: from.to_string(),
        to: to.to_string(),
    }
}

/// Homes named `homes`, each a unit and `members` documents tied to it.
fn stars(homes: &[&str], members: usize) -> ClusteredInput {
    let mut input = ClusteredInput::default();
    for home in homes {
        let unit = format!("units/{home}");
        input.bodies.push(body(&unit, Some(&unit), 20.0));
        for member in 0..members {
            let id = format!("work/{home}-{member}");
            input.bodies.push(body(&id, Some(&unit), 30.0));
            input.links.push(link(&id, &unit));
        }
    }
    input
}

fn home_centre(input: &ClusteredInput, layout: &ClusteredLayout, home: &str) -> Point {
    let at = positions(layout);
    let unit = format!("units/{home}");
    let members: Vec<Point> = input
        .bodies
        .iter()
        .filter(|body| body.home.as_deref() == Some(unit.as_str()))
        .map(|body| at[body.id.as_str()])
        .collect();
    let count = members.len() as f64;
    Point {
        x: members.iter().map(|p| p.x).sum::<f64>() / count,
        y: members.iter().map(|p| p.y).sum::<f64>() / count,
    }
}

fn bits(layout: &ClusteredLayout) -> Vec<(String, u64, u64)> {
    layout
        .positions
        .iter()
        .map(|(id, at)| (id.clone(), at.x.to_bits(), at.y.to_bits()))
        .collect()
}

#[test]
fn a_document_linked_into_two_homes_lies_between_them_and_one_linked_into_its_own_lies_in_it() {
    let mut input = stars(&["a", "b"], 6);
    // Both are at home in a; the first also answers to three of b's documents.
    input
        .bodies
        .push(body("roles/between", Some("units/a"), 30.0));
    input
        .bodies
        .push(body("roles/inside", Some("units/a"), 30.0));
    input.links.push(link("roles/between", "units/a"));
    input.links.push(link("roles/inside", "units/a"));
    for member in 0..3 {
        input
            .links
            .push(link("roles/between", &format!("work/b-{member}")));
        input
            .links
            .push(link("roles/inside", &format!("work/a-{member}")));
    }
    let layout = layout_clustered_graph(&input);
    let at = positions(&layout);
    let (a, b) = (
        home_centre(&input, &layout, "a"),
        home_centre(&input, &layout, "b"),
    );
    // Where a document falls along the line from a's centre (0) to b's (1), and how far off it.
    let along = |p: Point| {
        let (ux, uy) = (b.x - a.x, b.y - a.y);
        let length = (ux * ux + uy * uy).sqrt();
        let t = ((p.x - a.x) * ux + (p.y - a.y) * uy) / (length * length);
        let off = ((p.x - a.x) * uy - (p.y - a.y) * ux).abs() / length;
        (t, off / length)
    };
    let (t, off) = along(at["roles/between"]);
    assert!(
        (0.2..=0.8).contains(&t) && off < 0.5,
        "the document linked into both homes lies at {t} along the line between them, {off} off it"
    );
    let (t, _) = along(at["roles/inside"]);
    assert!(
        t < 0.2,
        "the document linked into its own home lies at {t} along the line to the other"
    );
}

#[test]
fn the_home_that_shares_the_most_lines_with_another_lies_beside_it() {
    let nearest_to_a = |heavy: &str| {
        let homes = ["a", "b", "c", "d", "e"];
        let mut input = stars(&homes, 5);
        for other in &homes[1..] {
            let shared = if *other == heavy { 4 } else { 1 };
            for member in 0..shared {
                input.links.push(link(
                    &format!("work/a-{member}"),
                    &format!("work/{other}-{member}"),
                ));
            }
        }
        let layout = layout_clustered_graph(&input);
        let a = home_centre(&input, &layout, "a");
        *homes[1..]
            .iter()
            .min_by(|p, q| {
                distance(a, home_centre(&input, &layout, p))
                    .total_cmp(&distance(a, home_centre(&input, &layout, q)))
            })
            .unwrap()
    };
    assert_eq!(nearest_to_a("c"), "c");
    assert_eq!(nearest_to_a("d"), "d");
}

#[test]
fn rooms_never_overlap_for_any_mix_of_sizes() {
    for seed in 1..=6_u64 {
        let mut input = folder(40 + 12 * seed as usize, 3 + seed as usize);
        let mut state = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
        for body in &mut input.bodies {
            state ^= state << 13;
            state ^= state >> 7;
            state ^= state << 17;
            body.radius = 14.0 + (state % 67) as f64;
        }
        assert_no_overlap(&input, &layout_clustered_graph(&input));
    }
}

#[test]
fn the_same_input_twice_gives_the_same_bytes() {
    let input = folder(120, 9);
    assert_eq!(
        bits(&layout_clustered_graph(&input)),
        bits(&layout_clustered_graph(&input))
    );
}

#[test]
fn with_nothing_held_the_picture_is_wider_than_tall() {
    let layout = layout_clustered_graph(&folder(80, 8));
    let width = layout.extent.max_x - layout.extent.min_x;
    let height = layout.extent.max_y - layout.extent.min_y;
    assert!(
        (1.2..=2.0).contains(&(width / height)),
        "{width} by {height}"
    );
}

/// 500 documents in 40 homes with 1,500 links, as an organization folder grows: a unit per home,
/// two roles in most homes held by it, the rest held by a role or the unit, and lines between
/// documents until there are 1,500, one in six to another home, all drawn by a fixed xorshift.
fn grown_folder() -> ClusteredInput {
    let mut state: u64 = 0x9e37_79b9_7f4a_7c15;
    let mut next = move |below: usize| {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state % below as u64) as usize
    };
    let homes = 40;
    let unit = |home: usize| format!("organization/units/u{home:02}");
    let mut input = ClusteredInput::default();
    let mut in_home: Vec<Vec<String>> = vec![Vec::new(); homes];
    for home in 0..homes {
        input
            .bodies
            .push(body(&unit(home), Some(&unit(home)), 24.0));
    }
    for role in 0..90 {
        let home = role % homes;
        let id = format!("organization/roles/r{role:03}");
        input.bodies.push(body(&id, Some(&unit(home)), 30.0));
        input.links.push(link(&id, &unit(home)));
        in_home[home].push(id);
    }
    let mut documents: Vec<(String, usize)> = Vec::new();
    for at in 0..370 {
        let home = next(homes);
        let id = format!("organization/work/d{at:03}");
        let holder = if in_home[home].is_empty() || next(4) == 0 {
            unit(home)
        } else {
            in_home[home][next(in_home[home].len())].clone()
        };
        input
            .bodies
            .push(body(&id, Some(&unit(home)), 18.0 + next(30) as f64));
        input.links.push(link(&id, &holder));
        documents.push((id, home));
    }
    let mut by_home: Vec<Vec<String>> = vec![Vec::new(); homes];
    for (id, home) in &documents {
        by_home[*home].push(id.clone());
    }
    while input.links.len() < 1_500 {
        let (from, home) = documents[next(documents.len())].clone();
        let to_home = if next(6) == 0 {
            (home + 1 + next(homes - 1)) % homes
        } else {
            home
        };
        let candidates = &by_home[to_home];
        if candidates.is_empty() {
            continue;
        }
        let to = candidates[next(candidates.len())].clone();
        if to != from {
            input.links.push(link(&from, &to));
        }
    }
    input
}

#[test]
fn in_500_documents_with_1500_links_nine_in_ten_sit_nearest_their_own_homes_centre() {
    let input = grown_folder();
    let layout = layout_clustered_graph(&input);
    assert_no_overlap(&input, &layout);
    let at = positions(&layout);
    let homes: Vec<String> = (0..40)
        .map(|home| format!("organization/units/u{home:02}"))
        .collect();
    let centres: Vec<Point> = homes
        .iter()
        .map(|home| {
            let members: Vec<Point> = input
                .bodies
                .iter()
                .filter(|body| body.home.as_deref() == Some(home.as_str()))
                .map(|body| at[body.id.as_str()])
                .collect();
            let count = members.len() as f64;
            Point {
                x: members.iter().map(|p| p.x).sum::<f64>() / count,
                y: members.iter().map(|p| p.y).sum::<f64>() / count,
            }
        })
        .collect();
    let (mut nearest_own, mut members) = (0, 0);
    for body in &input.bodies {
        let home = body.home.as_deref().unwrap();
        if body.id == home {
            continue;
        }
        members += 1;
        let p = at[body.id.as_str()];
        let own = homes.iter().position(|h| h == home).unwrap();
        let mine = distance(p, centres[own]);
        if centres.iter().all(|centre| distance(p, *centre) >= mine) {
            nearest_own += 1;
        }
    }
    assert!(
        nearest_own * 10 >= members * 9,
        "{nearest_own} of {members} documents sit nearest their own home's centre"
    );
}

#[test]
fn in_a_large_folder_held_positions_stay_and_a_new_document_moves_none() {
    let input = grown_folder();
    let shown = layout_clustered_graph(&input);
    let mut grown = input.clone();
    grown.held = shown.positions.iter().cloned().collect();
    grown.bodies.push(body(
        "organization/work/new",
        Some("organization/units/u07"),
        30.0,
    ));
    grown
        .links
        .push(link("organization/work/new", "organization/units/u07"));
    let after = layout_clustered_graph(&grown);
    let after_at = positions(&after);
    for (id, at) in &shown.positions {
        assert_eq!(after_at[id.as_str()], *at, "{id} moved");
    }
    assert_no_overlap(&grown, &after);
}

/// Every position finite, no two the same, and no rooms overlapping.
fn assert_spread(input: &ClusteredInput, layout: &ClusteredLayout) {
    assert_eq!(layout.positions.len(), input.bodies.len());
    for (id, at) in &layout.positions {
        assert!(at.x.is_finite() && at.y.is_finite(), "{id} is at {at:?}");
    }
    let extent = [
        layout.extent.min_x,
        layout.extent.min_y,
        layout.extent.max_x,
        layout.extent.max_y,
    ];
    assert!(extent.iter().all(|value| value.is_finite()), "{extent:?}");
    assert_no_overlap(input, layout);
}

#[test]
fn a_folder_with_no_document_lays_out_nothing() {
    let mut input = ClusteredInput::default();
    input.links.push(link("work/gone", "units/gone"));
    input
        .held
        .insert("work/gone".to_string(), Point { x: 3.0, y: 4.0 });
    let layout = layout_clustered_graph(&input);
    assert!(layout.positions.is_empty());
    assert_eq!(
        [
            layout.extent.min_x,
            layout.extent.min_y,
            layout.extent.max_x,
            layout.extent.max_y
        ],
        [0.0; 4]
    );
}

#[test]
fn one_document_sits_at_the_origin_with_or_without_a_home_or_where_it_was_shown() {
    for home in [None, Some("units/a")] {
        let input = ClusteredInput {
            bodies: vec![body("work/only", home, 20.0)],
            ..ClusteredInput::default()
        };
        let layout = layout_clustered_graph(&input);
        assert_eq!(
            layout.positions,
            vec![("work/only".to_string(), Point { x: 0.0, y: 0.0 })]
        );
        assert_eq!((layout.extent.min_x, layout.extent.max_y), (-20.0, 20.0));
    }
    let mut shown = ClusteredInput {
        bodies: vec![body("work/only", Some("units/a"), 20.0)],
        ..ClusteredInput::default()
    };
    shown
        .held
        .insert("work/only".to_string(), Point { x: 7.5, y: -2.0 });
    assert_eq!(
        layout_clustered_graph(&shown).positions,
        vec![("work/only".to_string(), Point { x: 7.5, y: -2.0 })]
    );
}

#[test]
fn documents_with_no_home_and_no_line_spread_apart() {
    for count in [2, 5] {
        let input = ClusteredInput {
            bodies: (0..count)
                .map(|k| body(&format!("roles/r{k}"), None, 20.0 + k as f64 * 7.0))
                .collect(),
            ..ClusteredInput::default()
        };
        assert_spread(&input, &layout_clustered_graph(&input));
    }
}

#[test]
fn a_large_folder_with_no_line_between_homes_spreads_its_homes_apart() {
    // Six homes of twenty, each a unit with its documents: 126 bodies and homes, laid out a home
    // at a time, with nothing between the homes.
    let input = stars(&["a", "b", "c", "d", "e", "f"], 19);
    assert_eq!(input.bodies.len(), 120);
    assert_spread(&input, &layout_clustered_graph(&input));
}

#[test]
fn a_large_folder_in_any_order_gives_the_same_positions() {
    let input = folder(150, 10);
    let first = layout_clustered_graph(&input);
    let mut shuffled = input.clone();
    shuffled.bodies.reverse();
    shuffled.bodies.rotate_left(41);
    shuffled.links.reverse();
    shuffled.links.rotate_left(13);
    assert_eq!(bits(&layout_clustered_graph(&shuffled)), bits(&first));
}
