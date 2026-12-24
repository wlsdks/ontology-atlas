//! A folder that grows one save at a time under an open map, as an agent writes it.

use super::saves::{Open, discs, sent, settling};
use super::*;

/// The longest side of what a layout draws.
fn side(layout: &FlatLayout) -> f64 {
    let at = layout.extent;
    (at.max_x - at.min_x).max(at.max_y - at.min_y)
}

fn away(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

/// The order a folder is written in.
#[derive(Clone, Copy, Debug)]
enum Written {
    /// Each domain with its capabilities, then the next.
    ByDomain,
    /// Every domain first, then one capability of each in turn.
    ByRound,
}

/// `projects` of `domains` of `capabilities`, written one concept a save, and the map after the
/// last: no save moves a concept on the map, and a domain a save crowded settles after it.
fn grown(
    projects: usize,
    domains: usize,
    capabilities: usize,
    written: Written,
) -> (Folder, FlatLayout) {
    let names = ["a", "b"];
    let of = |sizes: &[Vec<usize>]| -> Folder {
        let projects: Vec<_> = names.into_iter().zip(sizes.iter().cloned()).collect();
        folder_of(&projects)
    };
    let mut sizes: Vec<Vec<usize>> = vec![Vec::new(); projects];
    let mut layout = drawn(&of(&sizes), None);
    let mut save = |sizes: &[Vec<usize>]| {
        let folder = of(sizes);
        let now = drawn(&folder, Some(&sent(&layout)));
        let stands = places(&now);
        for (id, at) in places(&layout) {
            assert!(away(stands[id], at) < 1e-6, "{id} moved");
        }
        layout = match now.crowded.first() {
            Some(id) => drawn(&folder, Some(&settling(&now, &folder, id))),
            None => now,
        };
    };
    let first = match written {
        Written::ByDomain => capabilities,
        Written::ByRound => 0,
    };
    for d in 0..domains {
        for p in 0..projects {
            sizes[p].push(0);
            save(&sizes);
            for _ in 0..first {
                sizes[p][d] += 1;
                save(&sizes);
            }
        }
    }
    for _ in first..capabilities {
        for d in 0..domains {
            for p in 0..projects {
                sizes[p][d] += 1;
                save(&sizes);
            }
        }
    }
    (of(&sizes), layout)
}

/// Room a save keeps for names must not come from how wide the map already is: that map keeps more at
/// each save and widens again, many times what its concepts need (two projects of 40 show it, written
/// by round). And a new domain goes round its project's mark, not on along the last: two projects
/// written by domain otherwise draw twice as large.
#[test]
fn a_map_grown_by_many_saves_stays_near_the_size_it_opens_at() {
    for written in [Written::ByDomain, Written::ByRound] {
        for (projects, domains, capabilities) in [
            (1, 20, 4),
            (1, 20, 6),
            (1, 40, 4),
            (1, 40, 6),
            (1, 50, 4),
            (1, 50, 6),
            (2, 20, 4),
            (2, 40, 4),
        ] {
            let name = format!("{written:?}, {projects} of {domains}x{capabilities}");
            let (mut folder, layout) = grown(projects, domains, capabilities, written);
            let opened = side(&drawn(&folder, None));
            assert!(
                side(&layout) <= 1.1 * opened,
                "{name}: {:.0} grown, {opened:.0} opened",
                side(&layout)
            );
            if folder.model.grounds.is_empty() {
                folder.model.grounds.push(Ground {
                    project_id: folder.model.project_id.clone(),
                    domain_ids: folder.order.clone(),
                });
            }
            let own = discs(&folder, &layout);
            for (n, a) in own.iter().enumerate() {
                for b in own.iter().skip(n + 1) {
                    let clear = away(a.at, b.at) >= a.r + b.r - 1.5;
                    assert!(clear, "{name}: {} lies over {}", a.id, b.id);
                }
            }
        }
    }
}

/// The fewer px each project has, the wider the map shown: a new member still stands by its domain,
/// so its star has room and none already drawn is set out again.
#[test]
fn a_new_capability_stands_by_its_domain_among_many_projects() {
    let names: Vec<String> = (0..60).map(|k| format!("p{k:02}")).collect();
    let mut sizes: Vec<(&str, Vec<usize>)> = (names.iter())
        .map(|name| (name.as_str(), vec![3, 3, 3]))
        .collect();
    let was = drawn(&folder_of(&sizes), None);
    for k in 0..12 {
        let (project, d) = (k * 5, k % 3);
        sizes[project].1[d] += 1;
        let now = drawn(&folder_of(&sizes), Some(&sent(&was)));
        sizes[project].1[d] -= 1;
        let stands = places(&now);
        let domain = format!("{}/d{d}", names[project]);
        let from = |c: usize| {
            away(
                stands[domain.as_str()],
                stands[format!("{domain}/c{c}").as_str()],
            )
        };
        let others = (0..3).map(from).fold(0.0, f64::max);
        assert!(
            from(3) <= 2.0 * others,
            "{domain}: {:.0} away, the others {others:.0}",
            from(3)
        );
        assert_eq!(now.crowded, [""; 0], "{domain}");
    }
}

/// A folder can open with captions past the share of the window they rest at: a save that brings no
/// name takes none of them, and the next domain, whose name needs the room, does.
#[test]
fn a_save_that_brings_no_domain_takes_no_captions() {
    let names: Vec<String> = (0..8).map(|k| format!("p{k}")).collect();
    let mut sizes: Vec<(&str, Vec<usize>)> = (names.iter())
        .map(|name| (name.as_str(), vec![3, 3]))
        .collect();
    let opened = drawn(&folder_of(&sizes), None);
    assert!(!opened.compact_titles, "opens with captions");
    sizes[0].1[0] += 1;
    let capability = drawn(&folder_of(&sizes), Some(&sent(&opened)));
    assert!(!capability.compact_titles, "a new capability");
    sizes[0].1.push(3);
    let domain = drawn(&folder_of(&sizes), Some(&sent(&capability)));
    assert!(domain.compact_titles, "a new domain");
}

/// A concept that comes in no domain keeps off every project's mark, as it does off its domains.
#[test]
fn a_loose_concept_stands_on_no_project() {
    let mut over = Vec::new();
    let mut saves = 0;
    for projects in 1..=3 {
        for domains in [0, 1, 2, 3, 5] {
            for capabilities in [0, 1, 4] {
                let names = ["a", "b", "c"];
                let sizes: Vec<_> = (names.into_iter().take(projects))
                    .map(|name| (name, vec![capabilities; domains]))
                    .collect();
                for loose in [0, 1, 6] {
                    let mut open = Open::new(&sizes, loose, false);
                    let mut layout = drawn(&open.folder, None);
                    for _ in 0..6 {
                        saves += 1;
                        let id = open.id("loose");
                        open.folder.model.orphan_ids.push(id.clone());
                        layout = drawn(&open.folder, Some(&sent(&layout)));
                        let stands = places(&layout);
                        let mark = 16.0 * units_per_px(&open.folder, &layout).max(1.0);
                        for (name, _) in &sizes {
                            let gap = away(stands[id.as_str()], stands[name]);
                            if gap < mark + TOKENS.orphan_pitch / 2.0 {
                                over.push(format!(
                                    "{sizes:?} and {loose} loose: {id} {gap:.0} of {mark:.0}"
                                ));
                            }
                        }
                    }
                }
            }
        }
    }
    assert_eq!(over, [""; 0], "of {saves} saves");
}
