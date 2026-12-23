//! Saves of an open folder: whatever is added to or taken from whichever project, every concept
//! already on the map keeps its place, and what is new stands clear of all of it.

use super::*;
use crate::{Capability, Domain, FittedScales};

/// The next of a fixed run of numbers under `most`.
struct Lot(u64);

impl Lot {
    fn under(&mut self, most: usize) -> usize {
        self.0 = (self.0)
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        usize::try_from(self.0 >> 33).unwrap() % most.max(1)
    }
}

const NAMES: [&str; 8] = ["p0", "p1", "p2", "p3", "p4", "p5", "p6", "p7"];

/// An open folder that is saved again and again, each new concept with an id of its own.
struct Open {
    folder: Folder,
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
}

const EDITS: [Edit; 10] = [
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
];

impl Open {
    fn new(sizes: &[(&str, Vec<usize>)], loose: usize) -> Self {
        let mut folder = folder_of(sizes);
        folder.model.orphan_ids = (0..loose).map(|k| format!("loose/{k}")).collect();
        Self { folder, made: 0 }
    }

    fn id(&mut self, of: &str) -> String {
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
            (Edit::LessElement, _, Some(capability)) => {
                self.folder.model.capabilities[capability].element_ids.pop();
            }
            _ => {}
        }
    }
}

/// What the page sends after `layout` was drawn and the folder changed: what stays has its place, a
/// capability with other elements comes as a seed, and the scale is found again.
fn sent(was: &Folder, layout: &FlatLayout, now: &Folder) -> Pins {
    let mut pins = shown(layout);
    pins.fitted_at = None;
    let before: HashMap<&str, usize> = (was.model.capabilities.iter())
        .map(|c| (c.id.as_str(), c.element_ids.len()))
        .collect();
    for capability in &now.model.capabilities {
        if (before.get(capability.id.as_str())).is_some_and(|&n| n < capability.element_ids.len())
            && let Some(at) = pins.positions.remove(&capability.id)
        {
            pins.seeds.insert(capability.id.clone(), at);
        }
    }
    pins
}

/// A disc a layout draws for a domain, an item or a loose concept.
struct Drawn<'a> {
    ground: Option<usize>,
    id: &'a str,
    at: Point,
    r: f64,
}

fn discs<'a>(folder: &Folder, layout: &'a FlatLayout) -> Vec<Drawn<'a>> {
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
        });
        out.extend(cluster.items.iter().map(|item| Drawn {
            ground,
            id: &item.id,
            at: item_at[item.id.as_str()],
            r: item_reach(item, &TOKENS),
        }));
    }
    out.extend(layout.orphan_ids.iter().map(|id| Drawn {
        ground: None,
        id,
        at: stands[id.as_str()],
        r: TOKENS.orphan_pitch / 2.0,
    }));
    out
}

/// Draws `now` over `was`: every concept both hold stands where it stood, but those `takes_over`
/// names, and no two projects are drawn over each other.
fn saved(was: (&Folder, &FlatLayout), now: &Folder, takes_over: &str, name: &str) -> FlatLayout {
    let mut pins = sent(was.0, was.1, now);
    let held = |id: &str| takes_over.is_empty() || !id.starts_with(takes_over);
    pins.positions.retain(|id, _| held(id));
    pins.seeds.retain(|id, _| held(id));
    let layout = drawn(now, Some(&pins));
    let stands = places(&layout);
    for (id, at) in places(was.1) {
        if let Some(now) = stands.get(id).filter(|_| held(id)) {
            let moved = (now.x - at.x).hypot(now.y - at.y);
            assert!(moved < 1e-6, "{name}: {id} moved {moved:.1}");
        }
    }
    let count: usize = (now.model.domains.iter())
        .map(|d| 1 + d.capability_ids.len())
        .sum();
    let discs = discs(now, &layout);
    assert_eq!(
        discs.len(),
        count + now.model.orphan_ids.len(),
        "{name}: every concept is drawn"
    );
    for (n, a) in discs.iter().enumerate() {
        for b in discs.iter().skip(n + 1) {
            let clear = (a.at.x - b.at.x).hypot(a.at.y - b.at.y) >= a.r + b.r - 1e-6;
            assert!(
                clear || a.ground == b.ground,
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
            let mut open = Open::new(sizes, if n % 3 == 2 { n } else { 0 });
            let was = again(&open.folder);
            let first = drawn(&was, None);
            open.edit(Edit::Domain, ground, &mut lot);
            let name = format!("{sizes:?}, a domain in {}", sizes[ground].0);
            saved((&was, &first), &open.folder, "", &name);
        }
        let mut open = Open::new(sizes, if n % 3 == 2 { n } else { 0 });
        let mut layout = drawn(&open.folder, None);
        let mut name = format!("{sizes:?}");
        // Each save must also hold what the ones before it placed.
        for _ in 0..8 {
            let was = again(&open.folder);
            let edit = EDITS[lot.under(EDITS.len())];
            let ground = lot.under(open.folder.model.grounds.len());
            open.edit(edit, ground, &mut lot);
            name = format!("{name}, {edit:?} in {ground}");
            layout = saved((&was, &layout), &open.folder, "", &name);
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
                let mut open = Open::new(sizes, 0);
                let was = again(&open.folder);
                let first = drawn(&was, None);
                open.edit(edit, ground, &mut lot);
                let layout = saved((&was, &first), &open.folder, "", "one more");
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

#[test]
fn a_domain_another_project_takes_over_moves_nothing_else() {
    for sizes in [
        [
            ("p0", vec![5, 3, 5, 3, 2, 3, 3]),
            ("p1", vec![5, 1, 5, 1, 4]),
        ],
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
