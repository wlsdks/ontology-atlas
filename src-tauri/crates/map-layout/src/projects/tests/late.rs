//! What a save adds beside a project's mark, or a mark that comes after its domains: each disc is
//! drawn at the size the whole map shows, and at that size none lies over another.

use super::saves::{Lot, sent};
use super::*;

/// The px a page draws a project's or a domain's disc at, a capability's of two elements, and the
/// most it draws a capability's at.
const DISC_PX: f64 = 16.0;
const CAPABILITY_PX: f64 = 9.0;
const CAPABILITY_MOST_PX: f64 = 14.0;

/// How the domains stand that the late project lists.
#[derive(Clone, Copy, Debug)]
enum Stand {
    /// Where the save that brought them put them.
    AsSaved,
    Row,
    Ring,
    Cluster,
}

/// Whose the domains were until the late project listed them.
#[derive(Clone, Copy, Debug)]
enum Were {
    InNone,
    Anothers,
}

fn away(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}

fn in_window(mut folder: Folder, area: AreaPx) -> Folder {
    folder.frame.area_px = Some(area);
    folder.frame.cap_disc_px = CAPABILITY_MOST_PX;
    folder
}

fn window(lot: &mut Lot) -> AreaPx {
    let (width, height) = [(1300.0, 840.0), (1040.0, 700.0), (600.0, 700.0)][lot.under(3)];
    AreaPx { width, height }
}

/// `count` projects of a few domains of a few capabilities, fewer where there are many.
fn some_projects(names: &[String], lot: &mut Lot) -> Vec<(String, Vec<usize>)> {
    let most = if names.len() > 12 { 3 } else { 8 };
    let sizes = |lot: &mut Lot| (0..=lot.under(most)).map(|_| lot.under(5)).collect();
    names.iter().map(|n| (n.clone(), sizes(lot))).collect()
}

fn folder(sizes: &[(String, Vec<usize>)]) -> Folder {
    let sizes: Vec<(&str, Vec<usize>)> = (sizes.iter())
        .map(|(name, sizes)| (name.as_str(), sizes.clone()))
        .collect();
    folder_of(&sizes)
}

/// The folder of `sizes` whose last project lists the first `listed` of its domains, and has no file
/// before it lists one. The rest are where they `were`.
fn written(sizes: &[(String, Vec<usize>)], were: Were, listed: usize) -> Folder {
    let mut folder = folder(sizes);
    let others = sizes.len() - 1;
    let mut grounds = std::mem::take(&mut folder.model.grounds);
    if grounds.is_empty() {
        grounds.push(Ground {
            project_id: folder.model.project_id.clone(),
            domain_ids: folder.order.clone(),
        });
    }
    let rest = grounds.last_mut().unwrap().domain_ids.split_off(listed);
    if listed == 0 {
        grounds.pop();
    }
    // A folder's only project has every domain no other lists.
    let only = grounds.len() == 1;
    if rest.is_empty() {
    } else if only || (others > 0 && matches!(were, Were::Anothers)) {
        grounds[others.saturating_sub(1)].domain_ids.extend(rest);
    } else {
        grounds.push(Ground {
            project_id: None,
            domain_ids: rest,
        });
    }
    folder.model.project_id = grounds[0].project_id.clone();
    if grounds.iter().filter(|g| g.project_id.is_some()).count() > 1 {
        folder.model.grounds = grounds;
    }
    folder
}

/// The pins of `layout` with the late project's domains, their members with them, in `stand` beside
/// the map.
fn stood_in(stand: Stand, folder: &Folder, layout: &FlatLayout, lot: &mut Lot) -> Pins {
    let mut pins = sent(layout);
    let late = folder.order.iter().filter(|id| id.starts_with("late/"));
    let count = late.clone().count() as f64;
    let apart = 120.0 + lot.under(300) as f64;
    let from = Point {
        x: layout.extent.max_x + 600.0,
        y: lot.under(800) as f64 - 400.0,
    };
    for (k, id) in late.enumerate() {
        let (n, was) = (k as f64, pins.positions[id]);
        let (x, y) = match stand {
            Stand::AsSaved => continue,
            Stand::Row => (n * apart, 0.0),
            Stand::Ring => {
                let turn = std::f64::consts::TAU * n / count;
                let r = (apart * count / std::f64::consts::TAU).max(apart / 2.0);
                (r * turn.cos(), r * turn.sin())
            }
            Stand::Cluster => ((k % 4) as f64 * apart, (k / 4) as f64 * apart),
        };
        let by = Point {
            x: from.x + x + lot.under(40) as f64 - was.x,
            y: from.y + y + lot.under(40) as f64 - was.y,
        };
        let own = format!("{id}/");
        let moved = |one: &String| one == id || one.starts_with(&own);
        for (_, at) in pins.positions.iter_mut().filter(|(one, _)| moved(one)) {
            *at = shifted(*at, by);
        }
    }
    pins
}

/// The disc `id` lies over the most in px, of those `of` names, and by how much.
fn over(
    folder: &Folder,
    layout: &FlatLayout,
    id: &str,
    of: impl Fn(&str) -> bool,
) -> (f64, String) {
    let shown = units_per_px(folder, layout).max(1.0);
    let stands = places(layout);
    let px = |one: &str| {
        let capability = one.contains("/c");
        if capability { CAPABILITY_PX } else { DISC_PX }
    };
    let discs = (folder.model.capabilities.iter().map(|c| &c.id))
        .chain(folder.model.domains.iter().map(|d| &d.id))
        .chain(
            folder
                .model
                .grounds
                .iter()
                .filter_map(|g| g.project_id.as_ref()),
        );
    discs
        .filter(|one| *one != id && of(one))
        .map(|one| {
            let apart = away(stands[one.as_str()], stands[id]) / shown;
            (px(one) + px(id) - apart, one.clone())
        })
        .fold((0.0, String::new()), |a, b| if b.0 > a.0 { b } else { a })
}

/// Its mark goes among them, clear at the size it is drawn, and no save of its list moves anything.
#[test]
fn a_project_written_after_its_domains_covers_nothing() {
    let mut lot = Lot(11);
    let mut found = Vec::new();
    for n in 0..200 {
        let count = [0, 1, 2, 3, 5, 8, 13, 24, 40, 60][n % 10];
        let names: Vec<String> = (0..count).map(|k| format!("p{k:02}")).collect();
        let mut sizes = some_projects(&names, &mut lot);
        let late = 1 + lot.under(12);
        let area = window(&mut lot);
        let before = in_window(folder(&sizes), area);
        sizes.push(("late".into(), (0..late).map(|_| lot.under(5)).collect()));
        let were = [Were::InNone, Were::Anothers][n / 10 % 2];
        let stand = [Stand::AsSaved, Stand::Row, Stand::Ring, Stand::Cluster][lot.under(4)];
        let unlisted = in_window(written(&sizes, were, 0), area);
        let opened = (count > 0).then(|| sent(&drawn(&before, None)));
        let layout = drawn(&unlisted, opened.as_ref());
        let mut pins = stood_in(stand, &unlisted, &layout, &mut lot);
        // The list may name some of them now and the rest a save later.
        for listed in [1 + lot.under(late), late] {
            let name = format!("{n}: {count} projects, {listed} of {late}, {were:?} {stand:?}");
            let now = in_window(written(&sizes, were, listed), area);
            let layout = drawn(&now, Some(&pins));
            let stands = sent(&layout).positions;
            for (id, &at) in &pins.positions {
                assert!(away(stands[id], at) < 1e-6, "{name}: {id} moved");
            }
            let (by, on) = over(&now, &layout, "late", |_| true);
            if by > 1e-6 {
                found.push(format!("{name}: {by:.1} px over {on}"));
            }
            pins = sent(&layout);
        }
    }
    assert_eq!(found, [""; 0]);
}

/// Many projects show a map so small that a mark is drawn past the room its name was given.
#[test]
fn a_new_domain_or_capability_covers_no_project_among_many() {
    let mut lot = Lot(5);
    let mut found = Vec::new();
    for n in 0..60 {
        let count = [13, 24, 40][n % 3];
        let names: Vec<String> = (0..count).map(|k| format!("p{k:02}")).collect();
        let mut sizes = some_projects(&names, &mut lot);
        let area = window(&mut lot);
        let was = drawn(&in_window(folder(&sizes), area), None);
        let p = lot.under(count);
        let own = &mut sizes[p].1;
        let d = lot.under(own.len());
        let id = if n % 2 == 0 {
            own.push(2);
            format!("{}/d{}", names[p], own.len() - 1)
        } else {
            own[d] += 1;
            format!("{}/d{d}/c{}", names[p], own[d] - 1)
        };
        let now = in_window(folder(&sizes), area);
        let layout = drawn(&now, Some(&sent(&was)));
        let (by, on) = over(&now, &layout, &id, |one| !one.contains('/'));
        if by > 1e-6 {
            found.push(format!("{n}: {count} projects, {id} {by:.1} px over {on}"));
        }
    }
    assert_eq!(found, [""; 0]);
}
