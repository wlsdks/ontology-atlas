//! The organization map laid out by unit against what the stage relies on: no mark or title on
//! another, no spoke from a hub through one of its other members, every member nearest its own
//! hub, a family in one row, groups kept apart, held positions kept exactly, and one picture for
//! one folder in any order.
#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    clippy::panic,
    reason = "a test file: a bad index should fail the test loudly"
)]

use std::collections::HashMap;

use map_layout::{
    layout_by_unit, title_bounds, Bounds, Point, TitleSide, TitleSize, UnitLayout,
    UnitLayoutDocument, UnitLayoutInput, UnitLayoutLink, UnitPlace,
};

const GROUP_CLEAR: f64 = 80.0;

fn title(text: &str) -> TitleSize {
    TitleSize {
        width: 6.2 * text.chars().count() as f64 + 4.0,
        height: 16.0,
    }
}

fn hub(id: &str, parent: Option<&str>) -> UnitLayoutDocument {
    UnitLayoutDocument {
        id: id.to_string(),
        place: UnitPlace::Hub {
            parent: parent.map(str::to_string),
        },
        mark: if parent.is_some() { 26.0 } else { 32.0 },
        title: TitleSize {
            width: 140.0,
            height: 40.0,
        },
    }
}

fn member(id: &str, home: Option<&str>, rank: u8) -> UnitLayoutDocument {
    UnitLayoutDocument {
        id: id.to_string(),
        place: UnitPlace::Member {
            home: home.map(str::to_string),
            rank,
        },
        mark: 18.0,
        title: title(id.rsplit('/').next().unwrap()),
    }
}

fn link(from: &str, to: &str) -> UnitLayoutLink {
    UnitLayoutLink {
        from: from.to_string(),
        to: to.to_string(),
    }
}

/// Two families, a loose pair, a lone document and one with no links: the claims office with its
/// intake and its review team, and finance; a vendor choice and the vendor list belong to no unit.
fn small() -> UnitLayoutInput {
    let claims = "units/claims";
    let intake = "units/claims-intake";
    let review = "units/claims-review";
    let finance = "units/finance";
    let documents = vec![
        hub(claims, None),
        hub(intake, Some(claims)),
        hub(review, Some(claims)),
        hub(finance, None),
        member("roles/claims-lead", Some(claims), 0),
        member("roles/claims-analyst", Some(claims), 0),
        member("systems/claims-db", Some(claims), 1),
        member("work/refund-approval", Some(claims), 2),
        member("decisions/refund-threshold", Some(claims), 3),
        member("roles/intake-clerk", Some(intake), 0),
        member("work/intake", Some(intake), 2),
        member("roles/reviewer", Some(review), 0),
        member("roles/finance-lead", Some(finance), 0),
        member("systems/ledger", Some(finance), 1),
        member("commitments/ledger-access", Some(finance), 4),
        member("decisions/vendor-choice", None, 3),
        member("systems/vendor-list", None, 1),
        member("goals/faster-refunds", None, 5),
        member("roles/ops-manager", None, 0),
    ];
    let links = vec![
        link("roles/claims-lead", claims),
        link("roles/claims-analyst", claims),
        link("systems/claims-db", "roles/claims-lead"),
        link("work/refund-approval", "roles/claims-analyst"),
        link("work/refund-approval", "systems/claims-db"),
        link("work/refund-approval", "systems/ledger"),
        link("decisions/refund-threshold", "roles/claims-lead"),
        link("roles/intake-clerk", intake),
        link("work/intake", "roles/intake-clerk"),
        link("roles/reviewer", review),
        link("roles/finance-lead", finance),
        link("systems/ledger", finance),
        link("commitments/ledger-access", "roles/finance-lead"),
        link("commitments/ledger-access", "roles/claims-lead"),
        link("decisions/vendor-choice", "systems/vendor-list"),
        link("decisions/vendor-choice", "roles/finance-lead"),
        link("goals/faster-refunds", "work/refund-approval"),
        link("goals/faster-refunds", "roles/finance-lead"),
        link(intake, claims),
        link(review, claims),
    ];
    UnitLayoutInput {
        documents,
        links,
        held: HashMap::new(),
    }
}

/// `units` units, every fourth a child of an earlier one, with about `members` documents each and
/// a tenth of the documents in no unit; links drawn by a fixed xorshift, one in five across units.
fn folder(units: usize, members: usize) -> UnitLayoutInput {
    let mut state: u64 = 0x2545_f491_4f6c_dd1d;
    let mut next = move |below: usize| {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        (state % below.max(1) as u64) as usize
    };
    let unit = |at: usize| format!("units/u{at:03}");
    let mut documents: Vec<UnitLayoutDocument> = Vec::new();
    let mut links = Vec::new();
    for at in 0..units {
        let parent = (at % 4 == 3).then(|| unit(next(at)));
        documents.push(hub(&unit(at), parent.as_deref()));
        if let Some(parent) = parent {
            links.push(link(&unit(at), &parent));
        }
    }
    let count = units * members;
    for at in 0..count {
        let home = (next(10) != 0).then(|| unit(next(units)));
        let rank = next(6) as u8;
        let id = format!("documents/d{at:04}-{}", "x".repeat(next(14)));
        documents.push(member(&id, home.as_deref(), rank));
        let to = if next(5) == 0 || home.is_none() {
            documents[next(documents.len())].id.clone()
        } else {
            home.clone().unwrap()
        };
        links.push(link(&id, &to));
        if next(3) == 0 {
            links.push(link(&id, &documents[next(documents.len())].id.clone()));
        }
    }
    UnitLayoutInput {
        documents,
        links,
        held: HashMap::new(),
    }
}

#[derive(Clone, Copy, Debug)]
struct Rect {
    l: f64,
    t: f64,
    r: f64,
    b: f64,
}

fn rect(bounds: Bounds) -> Rect {
    Rect {
        l: bounds.min_x,
        t: bounds.min_y,
        r: bounds.max_x,
        b: bounds.max_y,
    }
}

fn overlap(a: Rect, b: Rect) -> bool {
    a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b
}

/// Whether segment `a`-`b` enters the inside of `box_`.
fn segment_enters(a: Point, b: Point, box_: Rect) -> bool {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let (mut enter, mut leave) = (0.0_f64, 1.0_f64);
    for (p, q) in [
        (-dx, a.x - box_.l),
        (dx, box_.r - a.x),
        (-dy, a.y - box_.t),
        (dy, box_.b - a.y),
    ] {
        if p == 0.0 {
            if q <= 0.0 {
                return false;
            }
            continue;
        }
        let ratio = q / p;
        if p < 0.0 {
            enter = enter.max(ratio);
        } else {
            leave = leave.min(ratio);
        }
    }
    enter < leave
}

fn distance_to_segment(p: Point, a: Point, b: Point) -> f64 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let length = dx * dx + dy * dy;
    let t = if length == 0.0 {
        0.0
    } else {
        (((p.x - a.x) * dx + (p.y - a.y) * dy) / length).clamp(0.0, 1.0)
    };
    let (cx, cy) = (a.x + t * dx, a.y + t * dy);
    ((p.x - cx).powi(2) + (p.y - cy).powi(2)).sqrt()
}

struct Drawn<'a> {
    doc: &'a UnitLayoutDocument,
    at: Point,
    side: TitleSide,
}

impl Drawn<'_> {
    fn mark(&self) -> Rect {
        Rect {
            l: self.at.x - self.doc.mark,
            t: self.at.y - self.doc.mark,
            r: self.at.x + self.doc.mark,
            b: self.at.y + self.doc.mark,
        }
    }

    fn title(&self) -> Rect {
        rect(title_bounds(
            self.at,
            self.doc.mark,
            self.doc.title,
            self.side,
        ))
    }

    fn home(&self) -> Option<&str> {
        match &self.doc.place {
            UnitPlace::Member { home, .. } => home.as_deref(),
            UnitPlace::Hub { .. } => None,
        }
    }

    fn is_hub(&self) -> bool {
        matches!(self.doc.place, UnitPlace::Hub { .. })
    }
}

fn drawn<'a>(input: &'a UnitLayoutInput, layout: &UnitLayout) -> Vec<Drawn<'a>> {
    let by_id: HashMap<&str, &UnitLayoutDocument> =
        input.documents.iter().map(|d| (d.id.as_str(), d)).collect();
    assert_eq!(layout.documents.len(), by_id.len());
    layout
        .documents
        .iter()
        .map(|placed| {
            assert!(placed.at.x.is_finite() && placed.at.y.is_finite());
            Drawn {
                doc: by_id[placed.id.as_str()],
                at: placed.at,
                side: placed.title,
            }
        })
        .collect()
}

fn assert_nothing_overlaps(input: &UnitLayoutInput, layout: &UnitLayout) {
    let all = drawn(input, layout);
    let boxes: Vec<(String, Rect)> = all
        .iter()
        .flat_map(|d| {
            [
                (format!("mark of {}", d.doc.id), d.mark()),
                (format!("title of {}", d.doc.id), d.title()),
            ]
        })
        .collect();
    for (i, (a_name, a)) in boxes.iter().enumerate() {
        for (b_name, b) in &boxes[i + 1..] {
            let same_document = a_name.split(" of ").nth(1) == b_name.split(" of ").nth(1);
            assert!(
                same_document || !overlap(*a, *b),
                "the {a_name} overlaps the {b_name}"
            );
        }
    }
}

fn assert_spokes_clear(input: &UnitLayoutInput, layout: &UnitLayout) {
    let all = drawn(input, layout);
    for hub in all.iter().filter(|d| d.is_hub()) {
        let members: Vec<&Drawn> = all
            .iter()
            .filter(|d| d.home() == Some(hub.doc.id.as_str()))
            .collect();
        for to in &members {
            for other in members.iter().filter(|o| o.doc.id != to.doc.id) {
                assert!(
                    !segment_enters(hub.at, to.at, other.title()),
                    "the spoke from {} to {} crosses the title of {}",
                    hub.doc.id,
                    to.doc.id,
                    other.doc.id
                );
                assert!(
                    distance_to_segment(other.at, hub.at, to.at) > other.doc.mark,
                    "the spoke from {} to {} crosses the mark of {}",
                    hub.doc.id,
                    to.doc.id,
                    other.doc.id
                );
            }
        }
    }
}

fn assert_members_nearest_their_hub(input: &UnitLayoutInput, layout: &UnitLayout) {
    let all = drawn(input, layout);
    let hubs: Vec<&Drawn> = all.iter().filter(|d| d.is_hub()).collect();
    let distance = |a: Point, b: Point| ((a.x - b.x).powi(2) + (a.y - b.y).powi(2)).sqrt();
    for member in &all {
        let Some(home) = member.home() else {
            continue;
        };
        let own = hubs.iter().find(|h| h.doc.id == home).unwrap();
        let mine = distance(member.at, own.at);
        for other in hubs.iter().filter(|h| h.doc.id != home) {
            assert!(
                mine < distance(member.at, other.at),
                "{} is nearer {} than its own hub {home}",
                member.doc.id,
                other.doc.id
            );
        }
    }
}

fn assert_groups_apart(layout: &UnitLayout) {
    for (i, a) in layout.groups.iter().enumerate() {
        for b in &layout.groups[i + 1..] {
            let (p, q) = (rect(a.bounds), rect(b.bounds));
            let gap = (q.l - p.r).max(p.l - q.r).max(q.t - p.b).max(p.t - q.b);
            assert!(
                gap >= GROUP_CLEAR - 1e-6,
                "groups {} and {} are {gap} apart",
                a.id,
                b.id
            );
        }
    }
}

fn assert_sound(input: &UnitLayoutInput) -> UnitLayout {
    let layout = layout_by_unit(input);
    assert_nothing_overlaps(input, &layout);
    assert_spokes_clear(input, &layout);
    assert_members_nearest_their_hub(input, &layout);
    assert_groups_apart(&layout);
    layout
}

fn at<'a>(layout: &'a UnitLayout, id: &str) -> &'a map_layout::PlacedDocument {
    layout.documents.iter().find(|d| d.id == id).unwrap()
}

#[test]
fn nothing_overlaps_no_spoke_crosses_a_member_and_every_member_is_nearest_its_hub() {
    assert_sound(&small());
    assert_sound(&folder(12, 6));
}

#[test]
fn a_unit_with_many_members_keeps_its_spokes_clear_in_tall_columns() {
    let mut input = UnitLayoutInput::default();
    input.documents.push(hub("units/large", None));
    for at in 0..60 {
        input.documents.push(member(
            &format!("roles/r{at:02}"),
            Some("units/large"),
            (at % 3) as u8,
        ));
    }
    let layout = assert_sound(&input);
    let left = layout
        .documents
        .iter()
        .filter(|d| d.title == TitleSide::Left)
        .count();
    assert_eq!(left, 30, "the columns hold half the members each");
}

#[test]
fn a_child_unit_stands_in_its_parents_row_with_the_parent_in_the_middle() {
    let layout = assert_sound(&small());
    let claims = at(&layout, "units/claims").at;
    let intake = at(&layout, "units/claims-intake").at;
    let review = at(&layout, "units/claims-review").at;
    assert_eq!((intake.y, review.y), (claims.y, claims.y));
    assert!(intake.x.min(review.x) < claims.x && claims.x < intake.x.max(review.x));
    assert_eq!(at(&layout, "units/claims").title, TitleSide::Below);
}

#[test]
fn a_grandchild_stands_beyond_its_parent_on_the_same_side() {
    let input = UnitLayoutInput {
        documents: vec![
            hub("units/a", None),
            hub("units/b", Some("units/a")),
            hub("units/c", Some("units/b")),
        ],
        ..UnitLayoutInput::default()
    };
    let layout = assert_sound(&input);
    let (a, b, c) = (
        at(&layout, "units/a").at,
        at(&layout, "units/b").at,
        at(&layout, "units/c").at,
    );
    assert_eq!((b.y, c.y), (a.y, a.y));
    assert!(a.x < b.x && b.x < c.x);
}

#[test]
fn units_part_of_each_other_in_a_circle_still_form_one_row() {
    let input = UnitLayoutInput {
        documents: vec![
            hub("units/a", Some("units/b")),
            hub("units/b", Some("units/a")),
            member("roles/r", Some("units/a"), 0),
        ],
        ..UnitLayoutInput::default()
    };
    let layout = assert_sound(&input);
    assert_eq!(layout.groups.len(), 1);
    assert_eq!(at(&layout, "units/a").at.y, at(&layout, "units/b").at.y);
}

#[test]
fn the_same_folder_gives_the_same_picture_twice_and_in_reversed_order() {
    for input in [small(), folder(10, 5)] {
        let once = layout_by_unit(&input);
        assert_eq!(layout_by_unit(&input), once);
        let mut reversed = input.clone();
        reversed.documents.reverse();
        reversed.links.reverse();
        assert_eq!(layout_by_unit(&reversed), once);
    }
}

#[test]
fn a_held_position_is_returned_unchanged_and_nothing_overlaps_it() {
    let fresh = layout_by_unit(&small());
    // The analyst dropped onto the finance lead, with the finance unit and its ledger held where
    // they were shown: the finance lead, free, gives way.
    let lead = at(&fresh, "roles/finance-lead").at;
    let dropped = Point {
        x: lead.x + 3.25,
        y: lead.y - 1.5,
    };
    let mut input = small();
    input
        .held
        .insert("roles/claims-analyst".to_string(), dropped);
    for kept in ["units/finance", "systems/ledger"] {
        input.held.insert(kept.to_string(), at(&fresh, kept).at);
    }
    input
        .held
        .insert("units/gone".to_string(), Point { x: 0.0, y: 0.0 });
    let layout = layout_by_unit(&input);
    assert_eq!(at(&layout, "roles/claims-analyst").at, dropped);
    for kept in ["units/finance", "systems/ledger"] {
        assert_eq!(at(&layout, kept).at, at(&fresh, kept).at);
    }
    assert_ne!(at(&layout, "roles/finance-lead").at, lead);
    assert_nothing_overlaps(&input, &layout);

    // Every shown document held where it was shown, and one new: the shown stay, the new one
    // lands clear of all of them.
    let mut grown = small();
    grown.held = fresh
        .documents
        .iter()
        .map(|d| (d.id.clone(), d.at))
        .collect();
    grown
        .documents
        .push(member("work/claims-intake-check", Some("units/claims"), 2));
    grown
        .links
        .push(link("work/claims-intake-check", "roles/claims-lead"));
    let after = layout_by_unit(&grown);
    for shown in &fresh.documents {
        assert_eq!(at(&after, &shown.id).at, shown.at);
    }
    assert_nothing_overlaps(&grown, &after);
}

#[test]
fn one_document_alone_and_one_unit_with_one_member() {
    let alone = UnitLayoutInput {
        documents: vec![member("roles/only", None, 0)],
        ..UnitLayoutInput::default()
    };
    let layout = assert_sound(&alone);
    assert_eq!(layout.documents.len(), 1);
    assert!(layout.groups.is_empty());

    let pair = UnitLayoutInput {
        documents: vec![
            hub("units/team", None),
            member("roles/lead", Some("units/team"), 0),
        ],
        links: vec![link("roles/lead", "units/team")],
        ..UnitLayoutInput::default()
    };
    let layout = assert_sound(&pair);
    let (team, lead) = (at(&layout, "units/team"), at(&layout, "roles/lead"));
    assert!(lead.at.y < team.at.y, "a member stands above its hub");
    assert_eq!(lead.title, TitleSide::Right);
}

#[test]
fn two_hundred_units_and_two_thousand_documents_stay_sound() {
    let input = folder(200, 9);
    let layout = assert_sound(&input);
    assert_eq!(layout.documents.len(), 200 + 1800);
}

#[test]
fn a_folder_with_no_units_falls_back_to_loose_groups() {
    let mut input = folder(0, 0);
    for at in 0..40 {
        input
            .documents
            .push(member(&format!("work/w{at:02}"), None, (at % 6) as u8));
    }
    for at in 0..30 {
        input.links.push(link(
            &format!("work/w{at:02}"),
            &format!("work/w{:02}", (at * 7 + 3) % 30),
        ));
    }
    let layout = assert_sound(&input);
    assert!(!layout.groups.is_empty());
    // The ten with no links line up in one row under the rest.
    let unlinked: Vec<f64> = (30..40)
        .map(|at| at_y(&layout, &format!("work/w{at:02}")))
        .collect();
    assert!(unlinked.iter().all(|&y| y == unlinked[0]));
    let linked_lowest = (0..30)
        .map(|at| at_y(&layout, &format!("work/w{at:02}")))
        .fold(f64::MIN, f64::max);
    assert!(unlinked[0] > linked_lowest);
}

fn at_y(layout: &UnitLayout, id: &str) -> f64 {
    at(layout, id).at.y
}

/// The positions of the small folder: a change in the picture is a diff of this file.
#[test]
fn the_small_folders_picture_is_the_golden_file() {
    let layout = layout_by_unit(&small());
    let text: String = layout
        .documents
        .iter()
        .map(|d| format!("{} {} {} {:?}\n", d.id, d.at.x, d.at.y, d.title))
        .collect();
    let golden = include_str!("goldens/unit-layout-small.txt");
    if text != golden {
        eprintln!("--- actual ---\n{text}--- end ---");
    }
    assert_eq!(text, golden);
}
