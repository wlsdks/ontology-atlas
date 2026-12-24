//! The layout's passes: place the domains once, then lay out every cluster and spread them again
//! at each title scale until the picture fits the area with every title block clear.
//!
//! Cost: O(I·D²) for the domains once, then O(P·D·(I·b² + R·n²)) for P ≤ 20 passes over D clusters
//! of b bodies and n members with R separation rounds; elements are O(E).

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};

use crate::cluster::{
    ClusterInput, LocalCluster, Partner, element_fan_radius, estimate_footprint, layout_cluster,
};
use crate::domains::{Spread, place_domains, spread_domains};
use crate::projects::{lay_out_projects, stands_beside};
use crate::room::{Disc, Star, clear_grown};
use crate::seed::{by_id, golden_angle, hypot, seed_angle};
use crate::seeded::seeded_flat_layout;
use crate::stop::{Stop, Stopped};
use crate::{
    AreaPx, Bounds, CapabilityDependency, Cluster, DialModel, FittedScales, FlatLayout, Frame,
    Item, LayoutTokens, OrderedPoints, Pins, Point, Title, direct_item_id, grow,
};

const MIN_ASPECT: f64 = 0.6;
const MAX_ASPECT: f64 = 2.6;
/// Layout passes that grow the title reservation until it covers the names at the fitted scale.
const TITLE_PASSES: u32 = 6;
const TITLE_PASS_MARGIN: f64 = 1.04;
/// A steeper secant means the titles alone outgrow the area: a larger reservation only shrinks the
/// fit, so the passes stop.
const MAX_TITLE_SLOPE: f64 = 0.9;
/// Captions that fit still rest when the name rows alone show the picture this many times larger.
const COMPACT_TITLE_GAIN: f64 = 1.25;
/// The first secant starts from an unscaled guess, so the passes never stop on it.
const FIRST_SECANT_PASS: u32 = 2;
/// Passes that keep members off the titles at the shown scale where the reservation could not reach it.
const MEMBER_PASSES: u32 = 4;

/// The frame one fit keeps clear: the area and one set of title blocks.
#[derive(Clone, Copy)]
pub(crate) struct FitFrame<'a> {
    pub(crate) area: Option<AreaPx>,
    pub(crate) titles: Option<&'a HashMap<String, Title>>,
    pub(crate) cap_disc_px: f64,
    pub(crate) hub_px: f64,
}

impl<'a> FitFrame<'a> {
    pub(crate) fn of(frame: Option<&'a Frame>) -> Self {
        match frame {
            Some(f) => FitFrame {
                area: f.area_px,
                titles: Some(&f.titles),
                cap_disc_px: f.cap_disc_px,
                hub_px: f.hub_px,
            },
            None => FitFrame {
                area: None,
                titles: None,
                cap_disc_px: 0.0,
                hub_px: 0.0,
            },
        }
    }
}

/// One domain's share of every pass: its items, where it sits, and what pulls on its members.
pub(crate) struct DomainBasis<'a> {
    pub(crate) id: &'a str,
    pub(crate) items: Vec<Item>,
    pub(crate) outward: f64,
    pub(crate) partners: Vec<Partner>,
    pub(crate) dependencies: Vec<&'a CapabilityDependency>,
}

/// What every pass of one layout shares. O(D² · I + C + deps).
pub(crate) struct GraphBasis<'a> {
    pub(crate) model: &'a DialModel,
    pub(crate) aspect: f64,
    pub(crate) domains: Vec<DomainBasis<'a>>,
    pub(crate) centres: HashMap<String, Point>,
    pub(crate) degree: HashMap<&'a str, u32>,
    pub(crate) threads: usize,
    /// Whether a domain with a pin stays though it grew over another: the caller makes room for what
    /// is new. A folder of one project moves the domain instead.
    pub(crate) shown_stay: bool,
    pub(crate) stop: &'a Stop<'a>,
}

/// Places a domain graph in world space. Domains go through ForceAtlas2 around the project, each
/// domain's capabilities through a local ForceAtlas2 with partner domains as weak far anchors, and
/// elements on a golden-angle fan. With a frame, the clusters spread to its aspect and every
/// domain's title block is kept clear at the scale the fit will show; the graph is fitted once more
/// to the name rows alone, and that picture wins when the full titles outgrow the area or it shows
/// clearly larger.
///
/// Clusters are laid out on up to `threads` threads (0 and 1 mean the caller's thread alone); the
/// result is the same bytes for any count.
pub fn layout_flat_graph(
    model: &DialModel,
    order: &[String],
    tokens: &LayoutTokens,
    pins: Option<&Pins>,
    frame: Option<&Frame>,
    threads: usize,
) -> FlatLayout {
    let input = LayoutInput {
        model,
        order,
        tokens,
        pins,
        frame,
        threads,
    };
    lay_out(&input, &Stop::never())
}

/// `layout_flat_graph` that asks `stopped` before every ForceAtlas2 iteration, every separation
/// round and every cluster, and gives `None` once it has answered yes. A layout never stopped is
/// the same bytes as `layout_flat_graph`'s. After the first yes `stopped` is not called again, and
/// each thread still at work returns at its next check.
pub fn layout_flat_graph_unless_stopped(
    model: &DialModel,
    order: &[String],
    tokens: &LayoutTokens,
    pins: Option<&Pins>,
    frame: Option<&Frame>,
    threads: usize,
    stopped: Stopped<'_>,
) -> Option<FlatLayout> {
    let input = LayoutInput {
        model,
        order,
        tokens,
        pins,
        frame,
        threads,
    };
    let stop = Stop::new(stopped);
    let layout = lay_out(&input, &stop);
    (!stop.seen()).then_some(layout)
}

#[derive(Clone, Copy)]
pub(crate) struct LayoutInput<'a> {
    pub(crate) model: &'a DialModel,
    pub(crate) order: &'a [String],
    pub(crate) tokens: &'a LayoutTokens,
    pub(crate) pins: Option<&'a Pins>,
    pub(crate) frame: Option<&'a Frame>,
    pub(crate) threads: usize,
}

/// Several projects are laid out by `projects`, which lays each out by what follows. A stopped
/// layout is not used, so the seeded one stands for it.
pub(crate) fn lay_out(input: &LayoutInput<'_>, stop: &Stop<'_>) -> FlatLayout {
    if stands_beside(input) {
        return lay_out_projects(input, stop).unwrap_or_else(|| {
            seeded_flat_layout(input.model, input.order, input.tokens, input.frame)
        });
    }
    let LayoutInput {
        model,
        order,
        tokens,
        pins,
        frame,
        threads,
    } = *input;
    let area = frame.and_then(|f| f.area_px);
    let aspect = aspect_of(area, tokens);
    let mut basis = graph_basis(model, order, tokens, pins, aspect, stop);
    basis.threads = threads.max(1);
    let full = FitFrame::of(frame);
    let name_rows = frame.and_then(|f| {
        f.compact_titles.as_ref().map(|titles| FitFrame {
            titles: Some(titles),
            ..full
        })
    });
    let titled = match (pins, name_rows) {
        (Some(p), Some(rows)) if p.compact_titles => rows,
        _ => full,
    };
    if let Some((pins, fitted)) = pins.and_then(|p| p.fitted_at.map(|f| (p, f)))
        && fitted.area_width_px == area.map(|a| a.width)
        && fitted.area_height_px == area.map(|a| a.height)
    {
        let mut layout = place_graph(
            &basis,
            tokens,
            Some(pins),
            titled,
            fitted.world_per_px,
            fitted.member_world_per_px,
        );
        layout.compact_titles = pins.compact_titles;
        layout.fitted_at = Some(fitted);
        return layout;
    }
    let Some(name_rows) = name_rows else {
        return fit_graph(&basis, tokens, pins, full).layout;
    };
    if let Some(pins) = pins.filter(|p| !p.positions.is_empty()) {
        let mut layout = fit_graph(&basis, tokens, Some(pins), titled).layout;
        layout.compact_titles = pins.compact_titles;
        return layout;
    }
    let full_fit = fit_graph(&basis, tokens, pins, full);
    if stop.seen() {
        return full_fit.layout;
    }
    let compact_fit = fit_graph(&basis, tokens, pins, name_rows);
    if full_fit.titles_hold && full_fit.shown <= compact_fit.shown * COMPACT_TITLE_GAIN {
        return full_fit.layout;
    }
    let mut layout = if compact_fit.shown <= full_fit.shown {
        compact_fit.layout
    } else {
        full_fit.layout
    };
    layout.compact_titles = true;
    layout
}

/// The shape the picture is spread to: the area's, within the clamps, or the token's without one.
pub(crate) fn aspect_of(area: Option<AreaPx>, tokens: &LayoutTokens) -> f64 {
    area.map_or(tokens.aspect, |a| {
        MAX_ASPECT.min(MIN_ASPECT.max(a.width / a.height))
    })
}

struct Fitted {
    layout: FlatLayout,
    titles_hold: bool,
    shown: f64,
}

/// One fit of the graph to the frame's titles: whether the fitted scale keeps every title block
/// clear, and the world units it shows per px.
fn fit_graph(
    basis: &GraphBasis<'_>,
    tokens: &LayoutTokens,
    pins: Option<&Pins>,
    frame: FitFrame<'_>,
) -> Fitted {
    let shown_of = |l: &FlatLayout| match frame.area {
        None => 1.0,
        Some(a) => 1.0_f64
            .max((l.extent.max_x - l.extent.min_x) / a.width)
            .max((l.extent.max_y - l.extent.min_y) / a.height),
    };
    let mut world_per_px = 1.0;
    let mut layout = place_graph(basis, tokens, pins, frame, world_per_px, world_per_px);
    let mut shown = shown_of(&layout);
    let (mut before_at, mut before_shown) = (world_per_px, shown);
    let mut pass = 1;
    while pass < TITLE_PASSES && shown > world_per_px && !basis.stop.seen() {
        let slope = if pass == 1 {
            0.0
        } else {
            (shown - before_shown) / (world_per_px - before_at).max(1e-6)
        };
        let outgrown = slope >= MAX_TITLE_SLOPE;
        if outgrown && pass > FIRST_SECANT_PASS {
            break;
        }
        let fixed_point = if outgrown {
            shown
        } else {
            (shown - slope * world_per_px) / (1.0 - slope)
        };
        before_at = world_per_px;
        before_shown = shown;
        world_per_px = shown.max(fixed_point) * TITLE_PASS_MARGIN;
        layout = place_graph(basis, tokens, pins, frame, world_per_px, world_per_px);
        shown = shown_of(&layout);
        pass += 1;
    }
    let titles_hold = shown <= world_per_px;
    let mut member_world_per_px = world_per_px;
    let mut pass = 0;
    while pass < MEMBER_PASSES && shown > member_world_per_px && !basis.stop.seen() {
        member_world_per_px = shown * TITLE_PASS_MARGIN;
        layout = place_graph(
            basis,
            tokens,
            pins,
            frame,
            world_per_px,
            member_world_per_px,
        );
        shown = shown_of(&layout);
        pass += 1;
    }
    layout.fitted_at = Some(FittedScales {
        world_per_px,
        member_world_per_px,
        area_width_px: frame.area.map(|a| a.width),
        area_height_px: frame.area.map(|a| a.height),
    });
    Fitted {
        layout,
        titles_hold,
        shown,
    }
}

fn items_of(
    model: &DialModel,
    capabilities: &HashMap<&str, &[String]>,
    domain_index: usize,
) -> Vec<Item> {
    let Some(d) = model.domains.get(domain_index) else {
        return Vec::new();
    };
    let sorted = |ids: &[String]| {
        let mut ids = ids.to_vec();
        ids.sort_by(|a, b| by_id(a, b));
        ids
    };
    let mut items: Vec<Item> = sorted(&d.capability_ids)
        .into_iter()
        .map(|id| {
            let element_ids = sorted(capabilities.get(id.as_str()).copied().unwrap_or(&[]));
            Item {
                id,
                domain_id: d.id.clone(),
                direct: false,
                element_ids,
            }
        })
        .collect();
    if !d.direct_element_ids.is_empty() {
        items.push(Item {
            id: direct_item_id(&d.id),
            domain_id: d.id.clone(),
            direct: true,
            element_ids: sorted(&d.direct_element_ids),
        });
    }
    items
}

/// The domains `order` names that the model has, in that order, each with its items: capabilities
/// by id, then the direct item. O(D + C log C + E log E).
pub(crate) fn domains_in_order<'a>(
    model: &'a DialModel,
    order: &[String],
) -> (Vec<&'a str>, Vec<Vec<Item>>) {
    let domain_index: HashMap<&str, usize> = model
        .domains
        .iter()
        .enumerate()
        .map(|(k, d)| (d.id.as_str(), k))
        .collect();
    let capabilities: HashMap<&str, &[String]> = model
        .capabilities
        .iter()
        .map(|c| (c.id.as_str(), c.element_ids.as_slice()))
        .collect();
    let in_order: Vec<(&'a str, usize)> = order
        .iter()
        .filter_map(|id| {
            domain_index
                .get(id.as_str())
                .and_then(|&k| model.domains.get(k).map(|d| (d.id.as_str(), k)))
        })
        .collect();
    let ids = in_order.iter().map(|&(id, _)| id).collect();
    let items = in_order
        .iter()
        .map(|&(_, k)| items_of(model, &capabilities, k))
        .collect();
    (ids, items)
}

/// Each capability's count of dependencies in either direction. O(deps).
pub(crate) fn dependency_degree(model: &DialModel) -> HashMap<&str, u32> {
    let mut degree: HashMap<&str, u32> = HashMap::new();
    for dep in &model.capability_dependencies {
        *degree.entry(dep.from.as_str()).or_insert(0) += 1;
        *degree.entry(dep.to.as_str()).or_insert(0) += 1;
    }
    degree
}

/// Where a domain's members start: away from the project, or at the domain's own seed angle when
/// there is none or the domain sits on it.
pub(crate) fn outward_of(model: &DialModel, id: &str, centre: Point) -> f64 {
    if model.project_id.is_some() && hypot(centre.x, centre.y) > 1e-6 {
        libm::atan2(centre.y, centre.x)
    } else {
        seed_angle(id)
    }
}

pub(crate) fn graph_basis<'a>(
    model: &'a DialModel,
    order: &[String],
    tokens: &LayoutTokens,
    pins: Option<&Pins>,
    aspect: f64,
    stop: &'a Stop<'a>,
) -> GraphBasis<'a> {
    let (ids, items) = domains_in_order(model, order);
    let estimates: HashMap<&str, f64> = ids
        .iter()
        .zip(&items)
        .map(|(&id, items)| (id, estimate_footprint(items, tokens)))
        .collect();
    let centres = place_domains(model, &ids, &estimates, pins, tokens, aspect, stop);

    let mut weights: HashMap<&str, HashMap<&str, f64>> =
        ids.iter().map(|&id| (id, HashMap::new())).collect();
    for f in &model.flows {
        if let Some(w) = weights.get_mut(f.a.as_str()) {
            *w.entry(f.b.as_str()).or_insert(0.0) += f.total;
        }
        if let Some(w) = weights.get_mut(f.b.as_str()) {
            *w.entry(f.a.as_str()).or_insert(0.0) += f.total;
        }
    }
    let mut domain_of_item: HashMap<&str, &str> = HashMap::new();
    let item_ids: Vec<Vec<String>> = items
        .iter()
        .map(|list| list.iter().map(|it| it.id.clone()).collect())
        .collect();
    for (&id, list) in ids.iter().zip(&item_ids) {
        for item in list {
            domain_of_item.insert(item.as_str(), id);
        }
    }
    let mut dependencies: HashMap<&str, Vec<&'a CapabilityDependency>> =
        ids.iter().map(|&id| (id, Vec::new())).collect();
    for dep in &model.capability_dependencies {
        let from = domain_of_item.get(dep.from.as_str()).copied();
        let to = domain_of_item.get(dep.to.as_str()).copied();
        if let Some(list) = from.and_then(|d| dependencies.get_mut(d)) {
            list.push(dep);
        }
        if let Some(to) = to.filter(|&t| Some(t) != from)
            && let Some(list) = dependencies.get_mut(to)
        {
            list.push(dep);
        }
    }
    let origin = Point { x: 0.0, y: 0.0 };
    let domains = ids
        .iter()
        .zip(items)
        .map(|(&id, items)| {
            let c = centres.get(id).copied().unwrap_or(origin);
            let outward = outward_of(model, id, c);
            let mut partners: Vec<(&str, f64)> = weights
                .get(id)
                .map_or_default(|w| w.iter().map(|(&k, &v)| (k, v)).collect());
            partners.sort_by(|a, b| by_id(a.0, b.0));
            let partners = partners
                .into_iter()
                .filter_map(|(other, _)| {
                    centres.get(other).map(|o| Partner {
                        domain_id: other.to_string(),
                        angle: libm::atan2(o.y - c.y, o.x - c.x),
                    })
                })
                .collect();
            DomainBasis {
                id,
                items,
                outward,
                partners,
                dependencies: dependencies.remove(id).unwrap_or_default(),
            }
        })
        .collect();
    let degree = dependency_degree(model);
    GraphBasis {
        model,
        aspect,
        domains,
        centres,
        degree,
        threads: 1,
        shown_stay: false,
        stop,
    }
}

/// Stops the layout when the worker holding it unwinds, so a panic in one cluster ends the others
/// at their next check instead of after the clusters left.
struct HaltOnPanic<'s, 'a>(&'s Stop<'a>);

impl Drop for HaltOnPanic<'_, '_> {
    fn drop(&mut self) {
        if std::thread::panicking() {
            self.0.halt();
        }
    }
}

/// `items.iter().map(f).collect()` on up to `threads` threads: each takes the next unclaimed item,
/// and the results are put back in item order, so the output does not depend on the thread count.
/// `stop` is asked before each item; a stopped map returns the items done, a prefix in order when
/// on one thread.
pub(crate) fn map_in_order<T: Sync, R: Send>(
    items: &[T],
    threads: usize,
    stop: &Stop<'_>,
    f: impl Fn(&T) -> R + Sync,
) -> Vec<R> {
    let threads = threads.min(items.len());
    if threads <= 1 {
        return items.iter().take_while(|_| !stop.now()).map(f).collect();
    }
    let next = AtomicUsize::new(0);
    let mut placed: Vec<(usize, R)> = std::thread::scope(|scope| {
        let workers: Vec<_> = (0..threads)
            .map(|_| {
                scope.spawn(|| {
                    let _halt_on_panic = HaltOnPanic(stop);
                    let mut done = Vec::new();
                    loop {
                        if stop.now() {
                            return done;
                        }
                        let k = next.fetch_add(1, Ordering::Relaxed);
                        let Some(item) = items.get(k) else {
                            return done;
                        };
                        done.push((k, f(item)));
                    }
                })
            })
            .collect();
        workers
            .into_iter()
            .flat_map(|worker| {
                worker
                    .join()
                    .unwrap_or_else(|panic| std::panic::resume_unwind(panic))
            })
            .collect()
    });
    placed.sort_by_key(|&(k, _)| k);
    placed.into_iter().map(|(_, r)| r).collect()
}

pub(crate) fn fallback_title(tokens: &LayoutTokens) -> Title {
    Title {
        half_width_px: tokens.title_half_px,
        top_px: tokens.title_drop_px - tokens.title_half_px / 2.0,
        bottom_px: tokens.title_drop_px + tokens.title_half_px / 2.0,
    }
}

/// One picture asked for: a graph, what holds it, and the scales its titles are read at.
#[derive(Clone, Copy)]
pub(crate) struct Placing<'a> {
    pub(crate) basis: &'a GraphBasis<'a>,
    pub(crate) pins: Option<&'a Pins>,
    pub(crate) frame: FitFrame<'a>,
    pub(crate) world_per_px: f64,
    pub(crate) member_world_per_px: f64,
}

pub(crate) fn place_graph(
    basis: &GraphBasis<'_>,
    tokens: &LayoutTokens,
    pins: Option<&Pins>,
    frame: FitFrame<'_>,
    world_per_px: f64,
    member_world_per_px: f64,
) -> FlatLayout {
    let placing = Placing {
        basis,
        pins,
        frame,
        world_per_px,
        member_world_per_px,
    };
    let locals = map_in_order(&basis.domains, basis.threads, basis.stop, |d| {
        placing.cluster(d, tokens)
    });
    placing.around(&locals, tokens)
}

/// `place_graph` for each of `asked`, on up to `threads` threads: first the clusters of all of them
/// as one list, so many small graphs fill the threads as one large one does, then each picture from
/// its clusters. `None` once `stop` answered yes.
pub(crate) fn place_graphs(
    asked: &[Placing<'_>],
    tokens: &LayoutTokens,
    threads: usize,
    stop: &Stop<'_>,
) -> Option<Vec<FlatLayout>> {
    let domains: Vec<(&Placing<'_>, &DomainBasis<'_>)> = (asked.iter())
        .flat_map(|placing| placing.basis.domains.iter().map(move |d| (placing, d)))
        .collect();
    let mut locals = map_in_order(&domains, threads, stop, |(placing, d)| {
        placing.cluster(d, tokens)
    })
    .into_iter();
    let each: Vec<(&Placing<'_>, Vec<LocalCluster>)> = (asked.iter())
        .map(|placing| {
            let own = locals.by_ref().take(placing.basis.domains.len());
            (placing, own.collect())
        })
        .collect();
    let made = map_in_order(&each, threads, stop, |(placing, locals)| {
        placing.around(locals, tokens)
    });
    (!stop.seen()).then_some(made)
}

impl Placing<'_> {
    fn title_at(&self, id: &str, scale: f64, tokens: &LayoutTokens) -> Bounds {
        let t = (self.frame.titles)
            .and_then(|titles| titles.get(id))
            .copied()
            .unwrap_or_else(|| fallback_title(tokens));
        Bounds {
            min_x: -t.half_width_px * scale,
            max_x: t.half_width_px * scale,
            min_y: t.top_px * scale,
            max_y: t.bottom_px * scale,
        }
    }

    fn cluster(&self, d: &DomainBasis<'_>, tokens: &LayoutTokens) -> LocalCluster {
        let no_pins = HashMap::new();
        let pinned = self.pins.map_or(&no_pins, |p| &p.positions);
        let grown = self.pins.map_or(&no_pins, |p| &p.seeds);
        let origin = Point { x: 0.0, y: 0.0 };
        let centre = (pinned.contains_key(d.id))
            .then(|| self.basis.centres.get(d.id).copied().unwrap_or(origin));
        let t = self.title_at(d.id, self.world_per_px, tokens);
        let room = hypot(t.min_x, t.min_y)
            .max(hypot(t.max_x, t.min_y))
            .max(hypot(t.min_x, t.max_y))
            .max(hypot(t.max_x, t.max_y));
        let input = ClusterInput {
            dependencies: &d.dependencies,
            domain_id: d.id,
            items: &d.items,
            outward: d.outward,
            partners: &d.partners,
            degree: &self.basis.degree,
            pinned,
            grown,
            centre,
            title: self.title_at(d.id, self.member_world_per_px, tokens),
            room,
            member_clearance: self.frame.cap_disc_px * self.member_world_per_px,
            stop: self.basis.stop,
        };
        layout_cluster(&input, tokens)
    }

    /// The picture from the graph's `locals`, one for each of its domains.
    fn around(&self, locals: &[LocalCluster], tokens: &LayoutTokens) -> FlatLayout {
        let basis = self.basis;
        let model = basis.model;
        let no_pins = HashMap::new();
        let pinned = self.pins.map_or(&no_pins, |p| &p.positions);
        let mut centres = basis.centres.clone();
        let footprints: HashMap<String, f64> = basis
            .domains
            .iter()
            .zip(locals)
            .map(|(d, local)| (d.id.to_string(), local.footprint))
            .collect();
        let spread = Spread {
            footprints: &footprints,
            pinned,
            has_hub: model.project_id.is_some(),
            hub_clearance: tokens
                .hub_clearance
                .max(self.frame.hub_px * self.world_per_px),
            aspect: basis.aspect,
        };
        spread_domains(&mut centres, &spread, tokens, basis.stop);
        let hub = spread.has_hub.then_some(spread.hub_clearance);
        let title_of = |id: &str| self.title_at(id, self.world_per_px, tokens);
        if !basis.shown_stay {
            clear_domains(basis, locals, pinned, &mut centres, hub, tokens, title_of);
        }
        let placed = basis
            .domains
            .iter()
            .zip(locals)
            .map(|(d, local)| (d.id, d.items.as_slice(), local));
        assemble(
            model, placed, &centres, title_of, pinned, tokens, basis.stop,
        )
    }
}

/// Beside domains that keep their place, moves each one that is new or grew off those it now
/// covers, as little as it must. Nothing happens where no domain has a pin.
/// O(D + C) when all are clear; see `clear_grown`.
fn clear_domains(
    basis: &GraphBasis<'_>,
    locals: &[LocalCluster],
    pinned: &HashMap<String, Point>,
    centres: &mut HashMap<String, Point>,
    hub: Option<f64>,
    tokens: &LayoutTokens,
    title_of: impl Fn(&str) -> Bounds,
) {
    if !basis.domains.iter().any(|d| pinned.contains_key(d.id)) {
        return;
    }
    let origin = Point { x: 0.0, y: 0.0 };
    let mut stars: Vec<Star> = basis
        .domains
        .iter()
        .zip(locals)
        .map(|(d, local)| {
            let kept = |id: &str| pinned.contains_key(id);
            let members = d
                .items
                .iter()
                .map(|item| Disc {
                    offset: local.offsets.get(&item.id).copied().unwrap_or(origin),
                    r: local.reach.get(&item.id).copied().unwrap_or(0.0),
                })
                .collect();
            Star::new(
                centres.get(d.id).copied().unwrap_or(origin),
                kept(d.id) && d.items.iter().all(|item| kept(&item.id)),
                members,
                title_discs(&title_of(d.id)),
                tokens,
            )
        })
        .collect();
    clear_grown(&mut stars, hub, tokens, basis.stop);
    for (d, star) in basis.domains.iter().zip(&stars) {
        centres.insert(d.id.to_string(), star.centre);
    }
}

/// The two discs that stand for a title: one round each half. O(1).
pub(crate) fn title_discs(title: &Bounds) -> [Disc; 2] {
    let width = title.max_x - title.min_x;
    let y = f64::midpoint(title.min_y, title.max_y);
    let r = (width / 4.0).max((title.max_y - title.min_y) / 2.0);
    [title.min_x + width / 4.0, title.max_x - width / 4.0].map(|x| Disc {
        offset: Point { x, y },
        r,
    })
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
/// The picture from each domain's centre and member offsets: the project, then per domain its
/// disc, its items and their element fans, then the orphans where a session showed them or in the
/// roomiest corner, every concept in the order it is first placed. O(D + C + E + orphans · D).
pub(crate) fn assemble<'d>(
    model: &DialModel,
    domains: impl Iterator<Item = (&'d str, &'d [Item], &'d LocalCluster)>,
    centres: &HashMap<String, Point>,
    title_of: impl Fn(&str) -> Bounds,
    pinned: &HashMap<String, Point>,
    tokens: &LayoutTokens,
    stop: &Stop<'_>,
) -> FlatLayout {
    let origin = Point { x: 0.0, y: 0.0 };
    let mut positions = OrderedPoints::default();
    let mut item_at = OrderedPoints::default();
    if let Some(project) = &model.project_id {
        positions.set(project, origin);
    }
    let hub_reach = if model.project_id.is_some() {
        tokens.domain_clearance
    } else {
        0.0
    };
    let mut extent = Bounds {
        min_x: -hub_reach,
        min_y: -hub_reach,
        max_x: hub_reach,
        max_y: hub_reach,
    };
    let mut clusters = Vec::new();
    // Every disc the orphans keep off: a domain's, and each member's with its element fan.
    let mut taken = Vec::new();
    let golden = golden_angle();
    for (domain_id, items, local) in domains {
        let centre = centres.get(domain_id).copied().unwrap_or(origin);
        positions.set(domain_id, centre);
        for item in items {
            let offset = local.offsets.get(&item.id).copied().unwrap_or(origin);
            let at = Point {
                x: centre.x + offset.x,
                y: centre.y + offset.y,
            };
            item_at.set(&item.id, at);
            if !item.direct {
                positions.set(&item.id, at);
            }
            let outward = if hypot(offset.x, offset.y) > 1e-6 {
                libm::atan2(offset.y, offset.x)
            } else {
                seed_angle(&item.id)
            };
            fan_elements(
                &mut positions,
                at,
                outward,
                &item.element_ids,
                tokens,
                golden,
            );
            let reach = local.reach.get(&item.id).copied().unwrap_or(0.0);
            grow(&mut extent, at, reach);
            taken.push((at, reach));
        }
        grow(&mut extent, centre, tokens.domain_clearance / 2.0);
        taken.push((centre, tokens.domain_clearance / 2.0));
        let title = title_of(domain_id);
        grow(
            &mut extent,
            Point {
                x: centre.x + title.min_x,
                y: centre.y + title.min_y,
            },
            0.0,
        );
        grow(
            &mut extent,
            Point {
                x: centre.x + title.max_x,
                y: centre.y + title.max_y,
            },
            0.0,
        );
        clusters.push(Cluster {
            domain_id: domain_id.to_string(),
            centre,
            footprint: local.footprint,
            items: items.to_vec(),
        });
    }

    let mut orphan_ids: Vec<String> = model
        .orphan_ids
        .iter()
        .filter(|id| !positions.has(id) && Some(*id) != model.project_id.as_ref())
        .cloned()
        .collect();
    orphan_ids.sort_by(|a, b| by_id(a, b));
    if !orphan_ids.is_empty() {
        let pitch = tokens.orphan_pitch;
        if let Some(kept) = kept_orphans(&orphan_ids, pinned, &taken, pitch, stop) {
            for (id, at) in orphan_ids.iter().zip(&kept.places) {
                positions.set(id, *at);
            }
            grow(&mut extent, kept.centre, kept.radius);
        } else {
            let radius = pitch * libm::sqrt(orphan_ids.len() as f64);
            let stars: Vec<(Point, f64)> =
                clusters.iter().map(|c| (c.centre, c.footprint)).collect();
            let centre = orphan_corner(&extent, &stars, radius, tokens.cluster_gap);
            for (k, id) in orphan_ids.iter().enumerate() {
                positions.set(id, orphan_slot(centre, k, pitch));
            }
            grow(&mut extent, centre, radius + pitch);
        }
    }
    FlatLayout {
        positions: positions.entries,
        item_at: item_at.entries,
        clusters,
        orphan_ids,
        crowded: Vec::new(),
        extent,
        compact_titles: false,
        fitted_at: None,
    }
}

fn fan_elements(
    positions: &mut OrderedPoints,
    at: Point,
    outward: f64,
    element_ids: &[String],
    tokens: &LayoutTokens,
    golden: f64,
) {
    let count = element_ids.len();
    let room = element_fan_radius(count, tokens);
    let hole = tokens.element_hole;
    for (j, id) in element_ids.iter().enumerate() {
        let j = j as f64;
        let r = if count == 1 {
            hole
        } else {
            libm::sqrt(hole * hole + (room * room - hole * hole) * ((j + 0.5) / count as f64))
        };
        let angle = outward + j * golden;
        positions.set(
            id,
            Point {
                x: at.x + libm::cos(angle) * r,
                y: at.y + libm::sin(angle) * r,
            },
        );
    }
}

/// The `k`th place of a golden-angle disc of orphans about `centre`.
pub(crate) fn orphan_slot(centre: Point, k: usize, pitch: f64) -> Point {
    let k = k as f64;
    let r = pitch * libm::sqrt(k + 0.5);
    let angle = k * golden_angle();
    Point {
        x: centre.x + libm::cos(angle) * r,
        y: centre.y + libm::sin(angle) * r,
    }
}

struct KeptOrphans {
    /// Each orphan's place, in the order they were asked for.
    places: Vec<Point>,
    centre: Point,
    radius: f64,
}

/// Places by the pitch-sized cell they stand in, so whether one is free asks nine cells.
pub(crate) struct Cells {
    pitch: f64,
    held: HashMap<(i64, i64), Vec<Point>>,
}

impl Cells {
    pub(crate) fn new(pitch: f64) -> Self {
        Self {
            pitch,
            held: HashMap::new(),
        }
    }

    #[expect(
        clippy::cast_possible_truncation,
        reason = "a cast past the range saturates, and every place out there shares the last cell"
    )]
    fn cell(&self, at: Point) -> (i64, i64) {
        (
            (at.x / self.pitch).floor() as i64,
            (at.y / self.pitch).floor() as i64,
        )
    }

    pub(crate) fn hold(&mut self, at: Point) {
        self.held.entry(self.cell(at)).or_default().push(at);
    }

    /// Whether every held place is a pitch or more from `at`. O(places in nine cells).
    pub(crate) fn free(&self, at: Point) -> bool {
        let (x, y) = self.cell(at);
        (-1..=1).all(|dx| {
            (-1..=1).all(|dy| {
                self.held
                    .get(&(x.saturating_add(dx), y.saturating_add(dy)))
                    .is_none_or(|near| {
                        near.iter()
                            .all(|p| hypot(p.x - at.x, p.y - at.y) >= self.pitch)
                    })
            })
        })
    }
}

/// Slots tried for each orphan of the group before it is placed afresh. A held place covers about
/// four slots, so only pins no picture had, such as one too far out to step from, use them up.
pub(crate) const SLOTS_PER_ORPHAN: usize = 8;

/// The orphan group where a session already showed it: every orphan with a pin keeps its place and
/// a new one takes the first free slot of the disc round them. `None` when fewer than half have a
/// pin, when a concept in `taken` now stands inside the group, when no free slot is near, or when
/// `stop`, asked once an orphan, answers yes. O(orphans + taken).
fn kept_orphans(
    orphan_ids: &[String],
    pinned: &HashMap<String, Point>,
    taken: &[(Point, f64)],
    pitch: f64,
    stop: &Stop<'_>,
) -> Option<KeptOrphans> {
    let held: Vec<Point> = orphan_ids
        .iter()
        .filter_map(|id| pinned.get(id).copied())
        .collect();
    if held.is_empty() || held.len() * 2 < orphan_ids.len() {
        return None;
    }
    let count = held.len() as f64;
    let centre = Point {
        x: held.iter().map(|p| p.x).sum::<f64>() / count,
        y: held.iter().map(|p| p.y).sum::<f64>() / count,
    };
    let mut cells = Cells::new(pitch);
    for at in held {
        cells.hold(at);
    }
    let mut slots = (0..orphan_ids.len() * SLOTS_PER_ORPHAN).map(|k| orphan_slot(centre, k, pitch));
    let mut places = Vec::with_capacity(orphan_ids.len());
    for id in orphan_ids {
        if stop.now() {
            return None;
        }
        let at = if let Some(&at) = pinned.get(id) {
            at
        } else {
            let at = slots.find(|&at| cells.free(at))?;
            cells.hold(at);
            at
        };
        places.push(at);
    }
    let radius = places
        .iter()
        .fold(0.0_f64, |r, p| r.max(hypot(p.x - centre.x, p.y - centre.y)))
        + pitch;
    taken
        .iter()
        .all(|(p, r)| hypot(p.x - centre.x, p.y - centre.y) >= radius + r)
        .then_some(KeptOrphans {
            places,
            centre,
            radius,
        })
}

fn corners_of(extent: &Bounds, offset: f64) -> [Point; 4] {
    [
        Point {
            x: extent.max_x + offset,
            y: extent.max_y + offset,
        },
        Point {
            x: extent.min_x - offset,
            y: extent.max_y + offset,
        },
        Point {
            x: extent.max_x + offset,
            y: extent.min_y - offset,
        },
        Point {
            x: extent.min_x - offset,
            y: extent.min_y - offset,
        },
    ]
}

/// The corner whose orphan disc keeps the most room from every cluster; ties go to the first. An
/// empty corner inside the extent wins over one outside it, so orphans do not widen the overview.
pub(crate) fn orphan_corner(
    extent: &Bounds,
    stars: &[(Point, f64)],
    radius: f64,
    gap: f64,
) -> Point {
    let room_at = |p: Point| {
        stars.iter().fold(f64::INFINITY, |least, (centre, reach)| {
            least.min(hypot(centre.x - p.x, centre.y - p.y) - reach)
        })
    };
    let pick = |corners: [Point; 4]| {
        let mut best = corners[0];
        let mut best_room = f64::NEG_INFINITY;
        for corner in corners {
            let room = room_at(corner);
            if room > best_room + 1e-6 {
                best = corner;
                best_room = room;
            }
        }
        (best, best_room)
    };
    let (inside, inside_room) = pick(corners_of(extent, -(radius + gap)));
    if inside_room >= radius + gap {
        inside
    } else {
        pick(corners_of(extent, radius + gap)).0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stop::tests::After;

    fn ids(names: &[&str]) -> Vec<String> {
        names.iter().map(|&n| n.to_string()).collect()
    }

    #[test]
    fn orphans_a_session_showed_keep_their_places_and_a_new_one_stands_beside_them() {
        let pitch = 10.0;
        let corner = Point { x: 400.0, y: 300.0 };
        let pinned: HashMap<String, Point> = ["a", "c"]
            .iter()
            .enumerate()
            .map(|(k, &id)| (id.to_string(), orphan_slot(corner, k, pitch)))
            .collect();
        let far = [(Point { x: 0.0, y: 0.0 }, 100.0)];

        let kept =
            kept_orphans(&ids(&["a", "b", "c"]), &pinned, &far, pitch, &Stop::never()).unwrap();
        assert_eq!(kept.places.first(), pinned.get("a"));
        assert_eq!(kept.places.get(2), pinned.get("c"));
        let new = kept.places[1];
        for at in pinned.values() {
            let apart = hypot(new.x - at.x, new.y - at.y);
            assert!(apart >= pitch, "{apart} from one already there");
        }
        assert!(hypot(new.x - corner.x, new.y - corner.y) < pitch * 4.0);

        let left = kept_orphans(&ids(&["c"]), &pinned, &far, pitch, &Stop::never()).unwrap();
        assert_eq!(left.places.first(), pinned.get("c"));
    }

    #[test]
    fn orphans_leave_a_place_a_concept_took_and_a_group_that_is_mostly_new() {
        let pitch = 10.0;
        let at = Point { x: 400.0, y: 300.0 };
        let pinned = HashMap::from([("a".to_string(), at)]);
        let beside = [(Point { x: 415.0, y: 300.0 }, 20.0)];
        assert!(kept_orphans(&ids(&["a"]), &pinned, &beside, pitch, &Stop::never()).is_none());
        assert!(kept_orphans(&ids(&["a"]), &pinned, &[], pitch, &Stop::never()).is_some());
        assert!(
            kept_orphans(&ids(&["a", "b", "c"]), &pinned, &[], pitch, &Stop::never()).is_none()
        );
        assert!(kept_orphans(&ids(&["b"]), &HashMap::new(), &[], pitch, &Stop::never()).is_none());
    }

    /// One new orphan beside 10,000 kept ones, near the slots a full disc leaves last. Comparing
    /// each slot with every kept place took 945 ms; the bound is on work, not time: every slot
    /// tried looks at the places of nine cells.
    #[test]
    fn a_new_orphan_looks_for_room_only_among_the_ones_near_it() {
        let pitch = 10.0;
        let origin = Point { x: 0.0, y: 0.0 };
        let mut cells = Cells::new(pitch);
        for k in 0..10_000 {
            cells.hold(orphan_slot(origin, k, pitch));
        }
        let most = cells.held.values().map(Vec::len).max().unwrap();
        assert!(most <= 4, "{most} places in one cell");
        for k in 0..10_000 {
            assert!(!cells.free(orphan_slot(origin, k, pitch)));
        }
        assert!(cells.free(orphan_slot(origin, 12_000, pitch)));
    }

    #[test]
    fn kept_orphans_ask_the_stop_once_each_and_end_where_a_pin_leaves_no_step() {
        let pitch = 10.0;
        let names: Vec<String> = (0..50).map(|k| format!("o{k:02}")).collect();
        let pinned: HashMap<String, Point> = names
            .iter()
            .enumerate()
            .map(|(k, id)| (id.clone(), orphan_slot(Point { x: 0.0, y: 0.0 }, k, pitch)))
            .collect();
        let after = After::new(3);
        let asked = || after.ask();
        assert!(kept_orphans(&names, &pinned, &[], pitch, &Stop::new(&asked)).is_none());
        assert_eq!(after.calls(), 3);

        for far in [1e30, f64::MAX, f64::INFINITY, f64::NAN] {
            let pinned = HashMap::from([("a".to_string(), Point { x: far, y: far })]);
            assert!(kept_orphans(&ids(&["a", "b"]), &pinned, &[], pitch, &Stop::never()).is_none());
        }
    }

    #[test]
    fn clusters_stop_being_claimed_once_the_stop_says_yes() {
        let items: Vec<usize> = (0..40).collect();
        let after = After::new(3);
        let asked = || after.ask();
        let done = map_in_order(&items, 1, &Stop::new(&asked), |&k| k);
        assert_eq!(done, vec![0, 1]);
        assert_eq!(after.calls(), 3);

        let after = After::new(3);
        let asked = || after.ask();
        let threads = 4;
        let done = map_in_order(&items, threads, &Stop::new(&asked), |&k| k);
        assert!(done.len() < items.len());
        assert!(after.calls() < 3 + threads, "{} calls", after.calls());
    }
}
