#![allow(
    clippy::indexing_slicing,
    clippy::unwrap_used,
    reason = "tests: a bad index or a missing value should fail loudly"
)]

use std::cell::Cell;

use super::*;
use crate::layout_flat_graph;

#[path = "../../tests/projects_input/mod.rs"]
mod projects_input;
use projects_input::{Folder, TOKENS, folder, folder_of};

thread_local! {
    /// How many grounds this thread has laid out.
    pub(super) static LAID_OUT: Cell<usize> = const { Cell::new(0) };
}

fn drawn(folder: &Folder, pins: Option<&Pins>) -> FlatLayout {
    let Folder {
        model,
        order,
        frame,
    } = folder;
    layout_flat_graph(model, order, &TOKENS, pins, Some(frame), 1)
}

fn places(layout: &FlatLayout) -> HashMap<&str, Point> {
    let at = layout.positions.iter().map(|(id, at)| (id.as_str(), *at));
    at.collect()
}

/// What the page keeps of a drawn layout: each project, domain and item.
fn shown(folder: &Folder, layout: &FlatLayout) -> Pins {
    let marks: HashSet<&String> = (folder.model.domains.iter().map(|d| &d.id))
        .chain(
            folder
                .model
                .grounds
                .iter()
                .filter_map(|g| g.project_id.as_ref()),
        )
        .collect();
    let positions = layout.positions.iter().filter(|(id, _)| marks.contains(id));
    Pins {
        positions: positions.chain(&layout.item_at).cloned().collect(),
        seeds: HashMap::new(),
        compact_titles: layout.compact_titles,
        fitted_at: layout.fitted_at,
    }
}

/// The box round everything `project` draws, at the scale the layout was fitted at.
fn ground(folder: &Folder, layout: &FlatLayout, project: &str) -> Bounds {
    let scale = layout.fitted_at.unwrap().world_per_px;
    let rows = folder.frame.compact_titles.as_ref();
    let titles = (rows.filter(|_| layout.compact_titles)).unwrap_or(&folder.frame.titles);
    let own = format!("{project}/");
    let bodies = layout.positions.iter().filter_map(|(id, at)| {
        if id != project && !id.starts_with(&own) {
            return None;
        }
        let title = titles.get(id).copied().unwrap_or(Title {
            half_width_px: 0.0,
            top_px: 0.0,
            bottom_px: 0.0,
        });
        Some(Bounds {
            min_x: at.x - title.half_width_px * scale,
            max_x: at.x + title.half_width_px * scale,
            min_y: at.y + title.top_px.min(0.0) * scale,
            max_y: at.y + title.bottom_px * scale,
        })
    });
    bodies.reduce(joined).unwrap()
}

const FOLDERS: [&[(&str, usize, usize)]; 6] = [
    &[("main", 6, 4), ("two", 2, 2), ("three", 1, 1)],
    &[("main", 6, 4), ("other", 5, 4)],
    &[("a", 2, 2), ("b", 2, 2)],
    &[
        ("a", 7, 5),
        ("b", 5, 5),
        ("c", 4, 3),
        ("d", 1, 1),
        ("e", 1, 0),
    ],
    &[("main", 12, 4), ("library", 3, 1), ("none", 0, 0)],
    &[
        ("a", 1, 1),
        ("b", 1, 1),
        ("c", 0, 0),
        ("d", 2, 1),
        ("e", 1, 0),
    ],
];

#[test]
fn an_empty_channel_runs_between_any_two_grounds() {
    for projects in FOLDERS {
        let folder = folder(projects);
        let layout = drawn(&folder, None);
        let scale = layout.fitted_at.unwrap().world_per_px;
        let block = projects.iter().skip(1).all(|p| p.1 > SMALL_DOMAINS);
        let least = if block { 96.0 } else { 56.0 } * scale;
        for (k, (one, ..)) in projects.iter().enumerate() {
            for (other, ..) in projects.iter().skip(k + 1) {
                let (a, b) = (
                    ground(&folder, &layout, one),
                    ground(&folder, &layout, other),
                );
                assert!(
                    apart(a, b, least),
                    "{one} {a:?} and {other} {b:?} in {projects:?}"
                );
            }
        }
    }
}

#[test]
fn a_first_project_that_leads_stands_exactly_as_it_does_alone() {
    let with_others = folder(&[("main", 8, 4), ("two", 2, 2), ("three", 3, 1)]);
    assert!(with_others.model.first_leads);
    let layout = drawn(&with_others, None);
    let now = places(&layout);
    let alone = drawn(&folder(&[("main", 8, 4)]), None);
    for (id, at) in places(&alone) {
        assert_eq!(now[id], at, "{id}");
    }
}

/// Two projects of two domains in one row read as one chain of six marks.
#[test]
fn two_projects_of_two_domains_stand_in_rows_of_their_own() {
    let layout = drawn(&folder(&[("a", 2, 3), ("b", 2, 2)]), None);
    let at = places(&layout);
    assert!((at["a"].y - at["b"].y).abs() > 100.0);
    for project in ["a", "b"] {
        let (mark, left, right) = (
            at[project],
            at[&*format!("{project}/d0")],
            at[&*format!("{project}/d1")],
        );
        assert!((left.y - mark.y).abs() < 1e-6 && (right.y - mark.y).abs() < 1e-6);
        assert!(left.x < mark.x && mark.x < right.x);
    }
}

#[test]
fn a_project_that_comes_or_goes_moves_no_other() {
    let steps: [(&[_], &[_]); 4] = [
        (&[("main", 6, 4)], &[("main", 6, 4), ("new", 2, 1)]),
        (&[("main", 6, 4)], &[("main", 6, 4), ("new", 6, 4)]),
        (
            &[("a", 5, 4), ("b", 5, 3), ("c", 1, 1)],
            &[("b", 5, 3), ("c", 1, 1)],
        ),
        (&[("a", 5, 4), ("b", 5, 3)], &[("b", 5, 3)]),
    ];
    for (before, after) in steps {
        let (before, after) = (folder(before), folder(after));
        let first = drawn(&before, None);
        let mut pins = shown(&before, &first);
        // A folder of one project keeps no place for its mark while that is the middle of the map.
        pins.positions.retain(|_, at| *at != ORIGIN);
        if before.model.grounds.is_empty() {
            pins.positions.insert("main".to_string(), ORIGIN);
        }
        let layout = drawn(&after, Some(&pins));
        let now = places(&layout);
        for (id, at) in places(&first) {
            if let Some(stands) = now.get(id) {
                let moved = (stands.x - at.x).hypot(stands.y - at.y);
                assert!(moved < 1e-6, "{id} moved {moved}");
            }
        }
        assert_eq!(layout.compact_titles, first.compact_titles);
    }
}

type Sizes = Vec<(&'static str, Vec<usize>)>;

/// The next of a fixed run of numbers under `most`.
fn drawn_lot(seed: &mut u64, most: u64) -> usize {
    *seed = seed
        .wrapping_mul(6_364_136_223_846_793_005)
        .wrapping_add(1_442_695_040_888_963_407);
    usize::try_from((*seed >> 33) % most).unwrap()
}

/// What the page sends after `was` was drawn and the folder became `now`: what stays has its place,
/// the scale is found again.
fn kept(was: &Folder, layout: &FlatLayout) -> Pins {
    let mut pins = shown(was, layout);
    let loose = (layout.positions.iter()).filter(|(id, _)| id.starts_with("loose/"));
    pins.positions.extend(loose.cloned());
    pins.fitted_at = None;
    pins
}

/// Saves `now` over `was` as drawn: every concept `was` showed must stand where it stood, but those
/// of `takes_over`, and no two projects may be drawn over each other.
fn saved(was: (&Folder, &FlatLayout), now: &Folder, takes_over: &str, name: &str) -> FlatLayout {
    let mut pins = kept(was.0, was.1);
    pins.positions
        .retain(|id, _| takes_over.is_empty() || !id.starts_with(takes_over));
    let layout = drawn(now, Some(&pins));
    let stands = places(&layout);
    for (id, at) in places(was.1) {
        if takes_over.is_empty() || !id.starts_with(takes_over) {
            let moved = (stands[id].x - at.x).hypot(stands[id].y - at.y);
            assert!(moved < 1e-6, "{name}: {id} moved {moved:.0}");
        }
    }
    let grounds = &now.model.grounds;
    let of: HashMap<&str, usize> = (grounds.iter().enumerate())
        .flat_map(|(k, g)| g.domain_ids.iter().map(move |id| (id.as_str(), k)))
        .collect();
    let discs: Vec<(usize, &str, Point, f64)> = (layout.clusters.iter())
        .flat_map(|c| {
            let k = of[c.domain_id.as_str()];
            let items = (c.items.iter()).map(move |i| (k, i.id.as_str(), item_reach(i, &TOKENS)));
            items.chain([(k, c.domain_id.as_str(), TOKENS.domain_clearance / 2.0)])
        })
        .map(|(k, id, r)| {
            let item = layout.item_at.iter().find(|(i, _)| i == id);
            (k, id, item.map_or_else(|| stands[id], |(_, at)| *at), r)
        })
        .collect();
    for (n, (k, one, a, r)) in discs.iter().enumerate() {
        for (other, two, b, q) in discs.iter().skip(n + 1) {
            let clear = (a.x - b.x).hypot(a.y - b.y) >= r + q - 1e-6;
            assert!(k == other || clear, "{name}: {one} lies over {two}");
        }
    }
    layout
}

/// `sizes` with one more domain in project `k`, and with one more capability in its last domain.
fn saves_of(sizes: &Sizes, k: usize) -> [(Sizes, &'static str); 2] {
    let (mut domain, mut capability) = (sizes.clone(), sizes.clone());
    domain[k].1.push(2);
    *capability[k].1.last_mut().unwrap() += 1;
    [(domain, "a domain"), (capability, "a capability")]
}

const NAMES: [&str; 6] = ["p0", "p1", "p2", "p3", "p4", "p5"];

#[test]
fn a_save_moves_no_concept_already_shown() {
    let mut cases: Vec<Sizes> = vec![
        vec![
            ("p0", vec![4, 4]),
            ("p1", vec![5, 5, 2, 1, 5, 3, 2]),
            ("p2", vec![1, 4]),
        ],
        vec![("p0", vec![5, 3, 5, 3, 2, 3, 3]), ("p1", vec![5, 1, 5, 1, 4])],
    ];
    let mut seed = 7;
    for n in 0..60 {
        let sizes = (NAMES.iter().take(2 + n % 4))
            .map(|&name| {
                let domains = 1 + drawn_lot(&mut seed, 7);
                (name, (0..domains).map(|_| 1 + drawn_lot(&mut seed, 5)).collect())
            })
            .collect();
        cases.push(sizes);
    }
    for (n, sizes) in cases.iter().enumerate() {
        let mut opened = folder_of(sizes);
        if n % 3 == 2 {
            opened.model.orphan_ids = (0..n).map(|k| format!("loose/{k}")).collect();
        }
        let save = |sizes: &Sizes| {
            let mut folder = folder_of(sizes);
            folder.model.orphan_ids.clone_from(&opened.model.orphan_ids);
            folder
        };
        let first = drawn(&opened, None);
        let mut with_another = sizes.clone();
        with_another.push(("p5", vec![2; 1 + n % 5]));
        let another = save(&with_another);
        let joined_in = saved((&opened, &first), &another, "", &format!("{sizes:?} and p5"));
        for (was, sizes, layout) in [
            (&opened, sizes, &first),
            (&another, &with_another, &joined_in),
        ] {
            for k in 0..sizes.len() {
                for (more, what) in saves_of(sizes, k) {
                    let name = format!("{sizes:?}, {what} in {}", sizes[k].0);
                    let once = save(&more);
                    let layout = saved((was, layout), &once, "", &name);
                    // The next save must hold what this one placed.
                    let twice = save(&saves_of(&more, k)[0].0);
                    saved((&once, &layout), &twice, "", &format!("{name}, then a domain"));
                }
            }
        }
    }
}

#[test]
fn a_domain_another_project_takes_over_moves_nothing_else() {
    for sizes in [
        [("p0", vec![5, 3, 5, 3, 2, 3, 3]), ("p1", vec![5, 1, 5, 1, 4])],
        [("p0", vec![4, 4, 2]), ("p1", vec![5, 5])],
    ] {
        let was = folder_of(&sizes);
        let layout = drawn(&was, None);
        let mut now = folder_of(&sizes);
        let goes = now.model.grounds[0].domain_ids.pop().unwrap();
        now.model.grounds[1].domain_ids.push(goes.clone());
        saved((&was, &layout), &now, &goes, &format!("{goes} in p1"));
    }
}

/// Counted, since a time says as much about the computer: every whole picture tried is one layout
/// of each project, and arranging lays nothing out.
#[test]
fn five_projects_take_a_bounded_number_of_layouts() {
    let five = folder(&[
        ("a", 7, 2),
        ("b", 6, 2),
        ("c", 5, 2),
        ("d", 4, 2),
        ("e", 3, 2),
    ]);
    LAID_OUT.set(0);
    drawn(&five, None);
    let fresh = LAID_OUT.get();
    let once_for_each_title_set = 5 * (SHAPES.len() + PASSES_MOST);
    assert!(fresh <= 2 * once_for_each_title_set, "{fresh} layouts");

    let layout = drawn(&five, None);
    LAID_OUT.set(0);
    let again = drawn(&five, Some(&shown(&five, &layout)));
    assert_eq!(LAID_OUT.get(), 5, "a save that changed nothing");
    assert_eq!(again.positions.len(), layout.positions.len());
}

#[test]
fn concepts_in_no_domain_and_domains_in_no_project_are_placed_once_and_kept() {
    let mut folder = folder(&[("a", 4, 2), ("b", 4, 2), ("c", 3, 1)]);
    folder.model.grounds[2].project_id = None;
    folder.model.orphan_ids = vec!["loose/1".to_string(), "loose/2".to_string()];
    let layout = drawn(&folder, None);
    let mut ids: Vec<&String> = layout.positions.iter().map(|(id, _)| id).collect();
    let count = ids.len();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(ids.len(), count);
    assert!(places(&layout).contains_key("loose/2"));
    let mut pins = shown(&folder, &layout);
    let loose = layout
        .positions
        .iter()
        .filter(|(id, _)| id.starts_with("loose/"));
    pins.positions.extend(loose.cloned());
    let again = drawn(&folder, Some(&pins));
    let now = places(&again);
    for (id, at) in places(&layout) {
        assert!((now[id].x - at.x).hypot(now[id].y - at.y) < 1e-6, "{id}");
    }
}

#[test]
fn a_folder_whose_forces_fail_still_has_every_project() {
    let folder = folder(&[("a", 4, 2), ("b", 2, 2), ("none", 0, 0)]);
    let layout = seeded_flat_layout(&folder.model, &folder.order, &TOKENS, Some(&folder.frame));
    let settled = drawn(&folder, None);
    let ids = |layout: &FlatLayout| -> HashSet<String> {
        layout.positions.iter().map(|(id, _)| id.clone()).collect()
    };
    assert_eq!(ids(&layout), ids(&settled));
    let at = places(&layout);
    assert!(at["a"].x < at["b"].x && at["b"].x < at["none"].x);
}

#[test]
fn a_layout_no_longer_asked_for_ends_without_a_picture() {
    let folder = folder(&[("a", 5, 4), ("b", 4, 4)]);
    let stop = || true;
    let layout = crate::layout_flat_graph_unless_stopped(
        &folder.model,
        &folder.order,
        &TOKENS,
        None,
        Some(&folder.frame),
        1,
        &stop,
    );
    assert!(layout.is_none());
}
