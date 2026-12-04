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
