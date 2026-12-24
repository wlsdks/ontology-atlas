//! Saves of an open folder: whatever is added to or taken from whichever project, every concept
//! already on the map keeps its place, and what is new stands clear of all of it.

use super::*;
use crate::{Capability, Domain, FittedScales};

/// The next of a fixed run of numbers under `most`.
pub(super) struct Lot(pub(super) u64);

impl Lot {
    pub(super) fn under(&mut self, most: usize) -> usize {
        self.0 = (self.0)
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        usize::try_from(self.0 >> 33).unwrap() % most.max(1)
    }
}

const NAMES: [&str; 8] = ["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"];

/// An open folder that is saved again and again, each new concept with an id of its own.
pub(super) struct Open {
    pub(super) folder: Folder,
    made: usize,
}

fn again(folder: &Folder) -> Folder {
    Folder {
        model: folder.model.clone(),
        order: folder.order.clone(),
        frame: folder.frame.clone(),
    }
}

#[derive(Clone, Copy, Debug)]
enum Edit {
    Domain,
    Capability,
    /// More of them at once than the domain holds, as an agent writes a whole domain.
    Capabilities,
    Element,
    Elements,
    Project,
    Loose,
    LessDomain,
    LessCapability,
    LessElement,
    /// A domain goes from one project to another.
    Moved,
    /// A new project file takes every domain the project holds, or those no project held.
    Claimed,
    /// Every second domain of a project goes to a new one.
    Split,
    /// A new project ahead of all others takes a domain of one.
    Ahead,
}

const EDITS: [Edit; 14] = [
    Edit::Domain,
    Edit::Capability,
    Edit::Capabilities,
    Edit::Element,
    Edit::Elements,
    Edit::Project,
    Edit::Loose,
    Edit::LessDomain,
    Edit::LessCapability,
    Edit::LessElement,
    Edit::Moved,
    Edit::Claimed,
    Edit::Split,
    Edit::Ahead,
];

impl Open {
    /// The folder of `sizes`, its last domains in no project where `in_none`.
    pub(super) fn new(sizes: &[(&str, Vec<usize>)], loose: usize, in_none: bool) -> Self {
        let mut folder = folder_of(sizes);
        if let Some(last) = folder.model.grounds.last_mut().filter(|_| in_none) {
            last.project_id = None;
        }
        folder.model.orphan_ids = (0..loose).map(|k| format!("loose/{k}")).collect();
        Self { folder, made: 0 }
    }

    pub(super) fn id(&mut self, of: &str) -> String {
        self.made += 1;
        format!("{of}/n{}", self.made)
    }

    fn add_capabilities(&mut self, domain: usize, count: usize) {
        let of = self.folder.model.domains[domain].id.clone();
        for _ in 0..count {
            let id = self.id(&of);
            self.folder.model.domains[domain]
                .capability_ids
                .push(id.clone());
            let element_ids = vec![format!("{id}/e0"), format!("{id}/e1")];
            (self.folder.model.capabilities).push(Capability { id, element_ids });
        }
    }

    /// `ids` go from the project `from` to a new one, `at` its place among the others.
    fn give_to_new(&mut self, ids: &[String], from: usize, at: usize) {
        let project = self.id("another");
        self.folder.model.grounds[from]
            .domain_ids
            .retain(|id| !ids.contains(id));
        let ground = Ground {
            project_id: Some(project),
            domain_ids: ids.to_vec(),
        };
        self.folder.model.grounds.insert(at, ground);
        // Domains in no project are a ground only while there are any.
        (self.folder.model.grounds).retain(|g| g.project_id.is_some() || !g.domain_ids.is_empty());
    }

    fn add_domain(&mut self, ground: usize, capabilities: usize) {
        let project = self.folder.model.grounds[ground].project_id.clone();
        let id = self.id(&project.unwrap_or_default());
        self.folder.model.domains.push(Domain {
            id: id.clone(),
            capability_ids: Vec::new(),
            direct_element_ids: Vec::new(),
        });
        self.folder.model.grounds[ground]
            .domain_ids
            .push(id.clone());
        self.folder.order.push(id);
        self.add_capabilities(self.folder.model.domains.len() - 1, capabilities);
    }

    /// One edit of project `ground`, any detail of it drawn by `lot`.
    fn edit(&mut self, edit: Edit, ground: usize, lot: &mut Lot) {
        let domain_ids = self.folder.model.grounds[ground].domain_ids.clone();
        let one_of = |ids: &[String], lot: &mut Lot| {
            (!ids.is_empty()).then(|| ids[lot.under(ids.len())].clone())
        };
        let domain = one_of(&domain_ids, lot)
            .and_then(|id| self.folder.model.domains.iter().position(|d| d.id == id));
        let capability = domain
            .and_then(|d| one_of(&self.folder.model.domains[d].capability_ids, lot))
            .and_then(|id| (self.folder.model.capabilities.iter()).position(|c| c.id == id));
        match (edit, domain, capability) {
            (Edit::Domain, ..) => self.add_domain(ground, lot.under(6)),
            (Edit::Project, ..) => {
                let id = self.id("another");
                self.folder.model.grounds.push(Ground {
                    project_id: Some(id),
                    domain_ids: Vec::new(),
                });
                let last = self.folder.model.grounds.len() - 1;
                for _ in 0..lot.under(5) {
                    self.add_domain(last, lot.under(5));
                }
            }
            (Edit::Loose, ..) => {
                let id = self.id("loose");
                self.folder.model.orphan_ids.push(id);
            }
            (Edit::Capability, Some(domain), _) => self.add_capabilities(domain, 1),
            (Edit::Capabilities, Some(domain), _) => {
                let held = self.folder.model.domains[domain].capability_ids.len();
                self.add_capabilities(domain, 2 * held + 3);
            }
            (Edit::Element | Edit::Elements, _, Some(capability)) => {
                let count = if matches!(edit, Edit::Element) { 1 } else { 6 };
                for _ in 0..count {
                    let of = self.folder.model.capabilities[capability].id.clone();
                    let id = self.id(&of);
                    self.folder.model.capabilities[capability]
                        .element_ids
                        .insert(0, id);
                }
            }
            (Edit::LessDomain, Some(domain), _) => {
                let gone = self.folder.model.domains.remove(domain).id;
                self.folder.order.retain(|id| *id != gone);
                self.folder.model.grounds[ground]
                    .domain_ids
                    .retain(|id| *id != gone);
                self.folder
                    .model
                    .flows
                    .retain(|f| f.a != gone && f.b != gone);
            }
            (Edit::LessCapability, Some(domain), Some(capability)) => {
                let gone = self.folder.model.capabilities.remove(capability).id;
                self.folder.model.domains[domain]
                    .capability_ids
                    .retain(|id| *id != gone);
            }
            (Edit::Moved, Some(domain), _) => {
                let id = self.folder.model.domains[domain].id.clone();
                let to = lot.under(self.folder.model.grounds.len());
                let grounds = &mut self.folder.model.grounds;
                grounds[ground].domain_ids.retain(|own| *own != id);
                grounds[to].domain_ids.push(id);
                grounds.retain(|g| g.project_id.is_some() || !g.domain_ids.is_empty());
            }
            (Edit::Claimed, Some(_), _) => {
                self.give_to_new(&domain_ids, ground, self.folder.model.grounds.len());
            }
            (Edit::Split, Some(_), _) => {
                let half: Vec<String> = domain_ids.iter().step_by(2).cloned().collect();
                self.give_to_new(&half, ground, self.folder.model.grounds.len());
            }
            (Edit::Ahead, Some(domain), _) => {
                let id = self.folder.model.domains[domain].id.clone();
                self.give_to_new(&[id], ground, 0);
            }
            (Edit::LessElement, _, Some(capability)) => {
                self.folder.model.capabilities[capability].element_ids.pop();
            }
            _ => {}
        }
    }
}

/// What the page sends after `layout` was drawn and the folder changed: every place, the scale to be
/// found again.
pub(super) fn sent(layout: &FlatLayout) -> Pins {
    let mut pins = shown(layout);
    pins.fitted_at = None;
    pins
}

/// A disc a layout draws for a domain, an item or a loose concept.
pub(super) struct Drawn<'a> {
    ground: Option<usize>,
    pub(super) id: &'a str,
    pub(super) at: Point,
    pub(super) r: f64,
    mark: bool,
}

pub(super) fn discs<'a>(folder: &'a Folder, layout: &'a FlatLayout) -> Vec<Drawn<'a>> {
    let of: HashMap<&str, usize> = (folder.model.grounds.iter().enumerate())
        .flat_map(|(k, g)| g.domain_ids.iter().map(move |id| (id.as_str(), k)))
        .collect();
    let item_at: HashMap<&str, Point> = (layout.item_at.iter())
        .map(|(id, at)| (id.as_str(), *at))
        .collect();
    let stands = places(layout);
    let mut out = Vec::new();
    for cluster in &layout.clusters {
        let ground = Some(of[cluster.domain_id.as_str()]);
        out.push(Drawn {
            ground,
            id: &cluster.domain_id,
            at: cluster.centre,
            r: TOKENS.domain_clearance / 2.0,
            mark: false,
        });
        out.extend(cluster.items.iter().map(|item| Drawn {
            ground,
            id: &item.id,
            at: item_at[item.id.as_str()],
            r: item_reach(item, &TOKENS),
            mark: false,
        }));
    }
    out.extend(layout.orphan_ids.iter().map(|id| Drawn {
        ground: None,
        id,
        at: stands[id.as_str()],
        r: TOKENS.orphan_pitch / 2.0,
        mark: false,
    }));
    // The disc of a project's mark, without its name.
    let scale = layout.fitted_at.map_or(1.0, |fitted| fitted.world_per_px);
    out.extend(
        (folder.model.grounds.iter().enumerate()).filter_map(|(k, g)| {
            let id = g.project_id.as_deref()?;
            Some(Drawn {
                ground: Some(k),
                id,
                at: stands[id],
                r: 16.0 * scale.min(1.0),
                mark: true,
            })
        }),
    );
    out
}

/// Draws `now` over `was`: every concept both hold stands where it stood, and no two projects are
/// drawn over each other, but for what a change of project left where it was.
fn saved(was: &FlatLayout, now: &Folder, name: &str) -> FlatLayout {
    drawn_over(was, &sent(was), now, name)
}

fn drawn_over(was: &FlatLayout, pins: &Pins, now: &Folder, name: &str) -> FlatLayout {
    let layout = drawn(now, Some(pins));
    let stands = places(&layout);
    let before = places(was);
    for (id, at) in &before {
        if let Some(now) = stands.get(id) {
            let moved = (now.x - at.x).hypot(now.y - at.y);
            assert!(moved < 1e-6, "{name}: {id} moved {moved:.1}");
        }
    }
    let count: usize = (now.model.domains.iter())
        .map(|d| 1 + d.capability_ids.len())
        .sum();
    let discs = discs(now, &layout);
    let marks = (now.model.grounds.iter()).filter(|g| g.project_id.is_some());
    assert_eq!(
        discs.len(),
        count + now.model.orphan_ids.len() + marks.count(),
        "{name}: every concept is drawn"
    );
    for (n, a) in discs.iter().enumerate() {
        for b in discs.iter().skip(n + 1) {
            let clear = (a.at.x - b.at.x).hypot(a.at.y - b.at.y) >= a.r + b.r - 1e-6;
            let both_stood = before.contains_key(a.id) && before.contains_key(b.id);
            let new_mark = [a, b].iter().any(|d| d.mark && !before.contains_key(d.id));
            assert!(
                clear || both_stood || (a.ground == b.ground && !new_mark),
                "{name}: {} lies over {}",
                a.id,
                b.id
            );
        }
    }
    layout
}

/// The two folders the review of this map found, then made-up ones.
fn cases() -> Vec<Vec<(&'static str, Vec<usize>)>> {
    let mut cases = vec![
        vec![
            ("p0", vec![4, 4]),
            ("p1", vec![5, 5, 2, 1, 5, 3, 2]),
            ("p2", vec![1, 4]),
        ],
        vec![
            ("p0", vec![5, 3, 5, 3, 2, 3, 3]),
            ("p1", vec![5, 1, 5, 1, 4]),
        ],
    ];
    let mut lot = Lot(7);
    for n in 0..48 {
        let sizes = (NAMES.iter().take(2 + n % 6)).map(|&name| {
            let domains = lot.under(8);
            (name, (0..domains).map(|_| lot.under(6)).collect())
        });
        cases.push(sizes.collect());
    }
    cases
}

#[test]
fn a_save_moves_no_concept_already_shown() {
    for (n, sizes) in cases().iter().enumerate() {
        let mut lot = Lot(n as u64);
        for ground in 0..sizes.len() {
            let of_project = [Edit::Moved, Edit::Claimed, Edit::Split, Edit::Ahead];
            for edit in [Edit::Domain, of_project[(n + ground) % 4]] {
                let mut open = Open::new(sizes, if n % 3 == 2 { n } else { 0 }, n % 4 == 1);
                let first = drawn(&open.folder, None);
                let name = format!("{sizes:?}, {edit:?} in {}", sizes[ground].0);
                open.edit(edit, ground, &mut lot);
                saved(&first, &open.folder, &name);
            }
        }
        let mut open = Open::new(sizes, if n % 3 == 2 { n } else { 0 }, n % 4 == 1);
        let mut layout = drawn(&open.folder, None);
        let mut name = format!("{sizes:?}");
        // Each save must also hold what the ones before it placed.
        for _ in 0..12 {
            let edit = EDITS[lot.under(EDITS.len())];
            let ground = lot.under(open.folder.model.grounds.len());
            open.edit(edit, ground, &mut lot);
            name = format!("{name}, {edit:?} in {ground}");
            layout = saved(&layout, &open.folder, &name);
        }
    }
}

/// The domains and marks nearest to a new domain, and the domains nearest to a new capability, say
/// whose it is: nothing else on the map does.
#[test]
fn what_is_new_stands_nearest_to_its_own() {
    let (mut all, mut strayed) = ([0, 0], [0, 0]);
    for (n, sizes) in cases().iter().take(30).enumerate() {
        let mut lot = Lot(n as u64);
        for ground in 0..sizes.len() {
            for (kind, edit) in [Edit::Domain, Edit::Capability].into_iter().enumerate() {
                let mut open = Open::new(sizes, 0, false);
                let first = drawn(&open.folder, None);
                open.edit(edit, ground, &mut lot);
                let layout = saved(&first, &open.folder, "one more");
                let at = places(&layout);
                let made = |id: &&&str| id.contains("/n1") && !id.contains("/n1/");
                let Some(&new) = at.keys().find(made) else {
                    continue;
                };
                let far = |id: &str| (at[id].x - at[new].x).hypot(at[id].y - at[new].y);
                let own = if kind == 0 {
                    sizes[ground].0
                } else {
                    new.rsplit_once('/').unwrap().0
                };
                let marks = (sizes.iter().map(|(project, _)| *project)).filter(|_| kind == 0);
                let domains = layout.clusters.iter().map(|c| c.domain_id.as_str());
                let nearest = (domains.chain(marks).filter(|id| *id != new))
                    .min_by(|a, b| far(a).total_cmp(&far(b)))
                    .unwrap();
                all[kind] += 1;
                strayed[kind] += usize::from(!nearest.starts_with(own));
            }
        }
    }
    assert!(
        strayed[0] * 500 <= all[0] && strayed[1] * 50 <= all[1],
        "{strayed:?} of {all:?} new domains and capabilities stand nearer to another's"
    );
}

/// A folder without a project file, whose domains stand round nothing, then two are written.
#[test]
fn project_files_written_over_a_folder_move_none_of_its_domains() {
    for (n, sizes) in cases().iter().filter(|sizes| sizes.len() > 1).enumerate() {
        let now = folder_of(sizes);
        let mut was = as_one_ground(&now);
        was.model.project_id = None;
        let layout = drawn(&was, None);
        saved(&layout, &now, &format!("{n}: {sizes:?} written"));
    }
}

/// What the page sends when `before` comes back after `less` was drawn: the places of what is still on
/// the map, and as seeds those of what had left it.
fn undone(before: &FlatLayout, less: &FlatLayout) -> Pins {
    let mut pins = sent(less);
    let had = before.positions.iter().chain(&before.item_at);
    pins.seeds = (had.filter(|(id, _)| !pins.positions.contains_key(id)))
        .cloned()
        .collect();
    pins
}

#[test]
fn what_a_save_removed_comes_back_to_where_it_stood() {
    for (n, sizes) in cases().iter().filter(|sizes| sizes.len() > 2).enumerate() {
        let mut lot = Lot(n as u64);
        let before_folder = Open::new(sizes, 3, n % 4 == 1).folder;
        let before = drawn(&before_folder, None);
        for edit in [Edit::LessDomain, Edit::LessCapability, Edit::LessElement] {
            let mut open = Open::new(sizes, 3, n % 4 == 1);
            open.edit(edit, lot.under(sizes.len()), &mut lot);
            let less = saved(&before, &open.folder, "less");
            let pins = undone(&before, &less);
            drawn_over(
                &before,
                &pins,
                &before_folder,
                &format!("{n}: {edit:?} undone"),
            );
        }
        let mut open = Open::new(sizes, 0, n % 4 == 1);
        let gone = open.folder.model.grounds.remove(lot.under(sizes.len()));
        open.folder.order.retain(|id| !gone.domain_ids.contains(id));
        let model = &mut open.folder.model;
        model.domains.retain(|d| !gone.domain_ids.contains(&d.id));
        let own = |id: &String| gone.domain_ids.contains(id);
        model.flows.retain(|f| !own(&f.a) && !own(&f.b));
        let less = saved(&before, &open.folder, "a project less");
        let pins = undone(&before, &less);
        drawn_over(
            &before,
            &pins,
            &before_folder,
            &format!("{n}: a project undone"),
        );
    }
}

/// Another project took the place meanwhile: the one that comes back stands clear of it, whole.
#[test]
fn what_comes_back_to_a_taken_place_stands_elsewhere() {
    let whole = folder(&[("a", 4, 3), ("b", 4, 3), ("c", 1, 2)]);
    let before = drawn(&whole, None);
    let less = folder(&[("a", 4, 3), ("c", 1, 2)]);
    let mut pins = sent(&drawn(&less, Some(&sent(&before))));
    pins.seeds = undone(&before, &drawn(&less, None)).seeds;
    // The small project now stands on a domain of the one that left.
    let at = places(&before);
    let by = Point {
        x: at["b/d0"].x - at["c/d0"].x,
        y: at["b/d0"].y - at["c/d0"].y,
    };
    for (id, p) in &mut pins.positions {
        if id == "c" || id.starts_with("c/") {
            *p = shifted(*p, by);
        }
    }
    let layout = drawn(&whole, Some(&pins));
    let stands = places(&layout);
    assert!((stands["b"].x - at["b"].x).hypot(stands["b"].y - at["b"].y) > 1.0);
    let boxes = ["a", "b", "c"].map(|project| ground(&whole, &layout, project));
    assert!(apart(boxes[1], boxes[0], 0.0) && apart(boxes[1], boxes[2], 0.0));
}

/// A new mark over the domains it holds stands among them, not beside the whole folder.
#[test]
fn a_project_written_over_domains_stands_among_them() {
    let now = folder_of(&[("a", vec![4, 4, 4, 4]), ("b", vec![3, 3, 3])]);
    let mut was = as_one_ground(&now);
    was.model.project_id = None;
    let layout = saved(&drawn(&was, None), &now, "written");
    let at = places(&layout);
    for (project, count) in [("a", 4), ("b", 3)] {
        let own: Vec<Point> = (0..count)
            .map(|d| at[format!("{project}/d{d}").as_str()])
            .collect();
        let far = |p: Point| (own.iter()).map(move |d| (d.x - p.x).hypot(d.y - p.y));
        let across = (own.iter().flat_map(|&d| far(d))).fold(0.0_f64, f64::max);
        let nearest = far(at[project]).fold(f64::INFINITY, f64::min);
        assert!(nearest < across, "{project}: {nearest} from {across}");
    }
}

/// The first project of a folder, its file written after its domains, stands clear among them: they
/// were laid out round no mark, the first of them where a mark would go.
#[test]
fn the_first_project_written_over_domains_stands_on_none() {
    let of = |count: usize| as_one_ground(&folder_of(&[("a", vec![3; count])]));
    let unlisted = |count: usize| {
        let mut folder = of(count);
        folder.model.project_id = None;
        folder
    };
    let mut layout = drawn(&unlisted(1), None);
    for count in 2..=8 {
        layout = drawn(&unlisted(count), Some(&sent(&layout)));
    }
    let written = drawn(&of(8), Some(&sent(&layout)));
    let stands = places(&written);
    let mark = stands["a"];
    for (id, at) in places(&layout) {
        let moved = (stands[id].x - at.x).hypot(stands[id].y - at.y);
        assert!(moved < 1e-6, "{id} moved {moved:.1}");
        let gap = (mark.x - at.x).hypot(mark.y - at.y);
        assert!(gap > TOKENS.domain_clearance / 2.0, "{gap:.0} from {id}");
    }
}

/// A folder in another window size is fitted again, from the places it has.
#[test]
fn another_window_size_moves_no_concept() {
    let was = folder(&[("a", 5, 3), ("b", 4, 2), ("c", 1, 2)]);
    let layout = drawn(&was, None);
    let mut now = again(&was);
    now.frame.area_px = Some(AreaPx {
        width: 620.0,
        height: 600.0,
    });
    let pins = Pins {
        fitted_at: layout.fitted_at.map(|fitted| FittedScales { ..fitted }),
        ..shown(&layout)
    };
    let after = drawn(&now, Some(&pins));
    let stands = places(&after);
    for (id, at) in places(&layout) {
        assert!((stands[id].x - at.x).hypot(stands[id].y - at.y) < 1e-6);
    }
}

#[test]
fn a_place_too_far_out_to_step_from_still_ends_the_layout() {
    let mut now = folder(&[("a", 3, 2), ("b", 2, 2)]);
    now.model.orphan_ids = vec!["loose/0".to_string(), "loose/1".to_string()];
    let layout = drawn(&now, None);
    for far in [1e30, f64::MAX, f64::INFINITY, f64::NAN] {
        for id in ["a", "b/d0", "a/d1/c0", "loose/0"] {
            let mut pins = shown(&layout);
            pins.fitted_at = None;
            pins.positions
                .insert(id.to_string(), Point { x: far, y: far });
            pins.positions.remove("a/d2");
            pins.positions.remove("a/d0/c1");
            pins.positions.remove("a/d0/c0/e1");
            pins.positions.remove("loose/1");
            let after = drawn(&now, Some(&pins));
            assert_eq!(after.positions.len(), layout.positions.len());
        }
    }
}

/// A save that gives every project a domain files what the map draws once, not once for each project
/// or again at another scale, and what it reads of that stays near what it read when this was
/// written.
#[test]
fn a_save_that_touches_every_project_files_what_is_drawn_once() {
    let names: Vec<String> = (0..60).map(|k| format!("p{k:02}")).collect();
    let of = |capabilities: Vec<usize>| -> Folder {
        let sizes: Vec<(&str, Vec<usize>)> = (names.iter())
            .map(|name| (name.as_str(), capabilities.clone()))
            .collect();
        folder_of(&sizes)
    };
    let was = drawn(&of(vec![3, 3, 3]), None);
    FILED.with(|count| count.set(0));
    READ.with(|count| count.set(0));
    let layout = drawn(&of(vec![3, 3, 3, 2]), Some(&sent(&was)));
    assert_eq!(layout.clusters.len(), 240);
    // A box and a mark for each project and each of its domains.
    let filed = 2 * 60 * (1 + 4);
    assert!(
        FILED.with(Cell::get) <= filed,
        "{} filed",
        FILED.with(Cell::get)
    );
    // About twice the 28 thousand it read when this was written.
    let read = READ.with(Cell::get);
    assert!(read <= 60_000, "{read} read");
}

/// `sent`, with the domain `id` to settle: pinned, a seed too, and none of its members in the pins.
pub(super) fn settling(layout: &FlatLayout, folder: &Folder, id: &str) -> Pins {
    let mut pins = sent(layout);
    let domain = (folder.model.domains.iter()).find(|d| d.id == id).unwrap();
    let own = |of: &String| *of == domain.id || !of.starts_with(&format!("{id}/"));
    pins.positions.retain(|of, _| own(of));
    pins.seeds.insert(id.to_string(), pins.positions[id]);
    pins
}

/// A star with no room left for what a save put in it says so, moves nothing by itself, and once
/// laid out again has the room, no concept of another domain moved for it. One project or two.
#[test]
fn a_crowded_domain_is_named_and_settles_alone() {
    let folders: [&[(&str, Vec<usize>)]; 2] = [
        &[("main", vec![6, 6])],
        &[("main", vec![6, 6]), ("other", vec![5, 4, 4])],
    ];
    for sizes in folders {
        let mut open = Open::new(sizes, 0, false);
        let mut layout = drawn(&open.folder, None);
        let id = open.folder.model.domains[0].id.clone();
        let mut saves = 0;
        while layout.crowded.is_empty() {
            assert!(saves < 60, "{sizes:?}: 60 elements more still have room");
            saves += 1;
            let element = open.id(&format!("{id}/c0"));
            (open.folder.model.capabilities[0].element_ids).push(element);
            let before = places(&layout)
                .into_iter()
                .map(|(id, at)| (id.to_string(), at));
            let before: HashMap<String, Point> = before.collect();
            layout = drawn(&open.folder, Some(&sent(&layout)));
            let now = places(&layout);
            assert!(before.iter().all(|(id, at)| now[id.as_str()] == *at));
        }
        assert_eq!(layout.crowded, [id.as_str()], "{sizes:?}");
        let settled = drawn(&open.folder, Some(&settling(&layout, &open.folder, &id)));
        assert_eq!(settled.crowded, [""; 0], "{sizes:?}");
        let was = places(&layout);
        for (other, at) in places(&settled) {
            assert!(other.starts_with(&id) || was[other] == at, "{other}");
        }
        if open.folder.model.grounds.is_empty() {
            open.folder.model.grounds.push(Ground {
                project_id: open.folder.model.project_id.clone(),
                domain_ids: open.folder.order.clone(),
            });
        }
        let own = discs(&open.folder, &settled);
        for (n, a) in own.iter().enumerate() {
            for b in own.iter().skip(n + 1) {
                let clear = (a.at.x - b.at.x).hypot(a.at.y - b.at.y) >= a.r + b.r - 1.5;
                assert!(clear, "{sizes:?}: {} lies over {}", a.id, b.id);
            }
        }
    }
}

/// A new member stays off the names on the map while its domain's ground has other room, and takes
/// the place it would have had when it has none.
#[test]
fn a_new_member_stands_off_the_names_already_drawn() {
    let mut open = Open::new(&[("main", vec![6, 6])], 0, false);
    let was = drawn(&open.folder, None);
    open.add_capabilities(0, 1);
    let id = open.folder.model.capabilities.last().unwrap().id.clone();
    let round = |at: Point, by: f64| Bounds {
        min_x: at.x - by,
        max_x: at.x + by,
        min_y: at.y - 10.0,
        max_y: at.y + 10.0,
    };
    let beside = |names: Vec<Bounds>| {
        let pins = Pins {
            names,
            ..sent(&was)
        };
        places(&drawn(&open.folder, Some(&pins)))[id.as_str()]
    };
    let free = beside(Vec::new());
    let name = round(free, 60.0);
    let off = beside(vec![name]);
    let over = (off.x - free.x).abs() < 60.0 && (off.y - free.y).abs() < 10.0;
    assert!(!over, "{off:?} lies over the name round {free:?}");
    let everywhere = Bounds {
        min_y: -9e4,
        max_y: 9e4,
        ..round(free, 9e4)
    };
    assert_eq!(beside(vec![everywhere]), free);
}
