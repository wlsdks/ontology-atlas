//! The Flat map's settled positions. Domains go through ForceAtlas2 around the project, each
//! domain's capabilities through a local ForceAtlas2 with partner domains as weak far anchors, and
//! elements on a closed-form golden-angle fan; the picture is then fitted to the screen area,
//! keeping every domain's title block clear at the scale the fit will show. The organization map's
//! documents are laid out by unit (`unit_layout.rs`): each unit a hub with its own documents in two
//! columns above it, a family of units in one row, the rows and loose groups placed one at a time
//! by the length of their links.
//!
//! An organization too large for that stands on one sheet of columns (`unit_sheet`).
//!
//! The hex board (`hex`) is laid out from the graph itself (`concept_graph`), arithmetic from one
//! end to the other: nothing in it settles or searches.
//!
//! Neural's cloud (`neural`) is every concept as a point in space, one cluster per domain, relaxed
//! under the pull of its relations.
//!
//! Pure: no Tauri, no async runtime, and every transcendental function from `libm`, so one input
//! gives the same bytes on every OS and for any thread count. The look follows the WebView's
//! TypeScript layout within the tolerances of `tests/golden_layout.rs`. A caller can stop a layout
//! between units of work (`layout_flat_graph_unless_stopped`); a layout that fails falls back to
//! the closed-form starting places (`seeded_flat_layout`); `wire` carries one request and its
//! reply as bytes and answers it.
#![expect(
    clippy::cast_possible_truncation,
    clippy::cast_precision_loss,
    reason = "layout math rounds positions to pixels and counts to f64; counts stay far below 2^52 and `as` saturates"
)]

mod cluster;
pub mod concept_graph;
mod domains;
mod fit;
mod force_atlas2;
pub mod hex;
pub mod neural;
mod projects;
pub mod radial;
mod room;
mod seed;
mod seeded;
mod separate;
mod stop;
mod unit_layout;
pub mod unit_sheet;
pub mod wire;

use std::collections::HashMap;

pub use fit::{layout_flat_graph, layout_flat_graph_unless_stopped};
pub use seeded::seeded_flat_layout;
pub use stop::Stopped;
pub use unit_layout::{
    PlacedDocument, PlacedGroup, TitleSide, TitleSize, UnitLayout, UnitLayoutDocument,
    UnitLayoutInput, UnitLayoutLink, UnitPlace, layout_by_unit, title_bounds,
};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub min_x: f64,
    pub min_y: f64,
    pub max_x: f64,
    pub max_y: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Domain {
    pub id: String,
    pub capability_ids: Vec<String>,
    pub direct_element_ids: Vec<String>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Capability {
    pub id: String,
    pub element_ids: Vec<String>,
}

/// Relations rolled up between two domains, `total` of them.
#[derive(Clone, Debug, PartialEq)]
pub struct DomainFlow {
    pub a: String,
    pub b: String,
    pub total: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct CapabilityDependency {
    pub from: String,
    pub to: String,
    pub from_domain: String,
    pub to_domain: String,
}

/// One of several projects and its domains, or the domains no project holds.
#[derive(Clone, Debug, PartialEq)]
pub struct Ground {
    pub project_id: Option<String>,
    /// In their order round the project.
    pub domain_ids: Vec<String>,
}

/// The containment the map draws: the project, its domains, their capabilities and elements.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct DialModel {
    /// The folder's project; of several, the fullest.
    pub project_id: Option<String>,
    /// Every project of a folder that holds several, the fullest first, then the domains in none;
    /// empty with one project or none.
    pub grounds: Vec<Ground>,
    /// The first ground holds at least two thirds of what the projects hold, so it keeps the
    /// picture it has alone.
    pub first_leads: bool,
    pub domains: Vec<Domain>,
    pub capabilities: Vec<Capability>,
    pub flows: Vec<DomainFlow>,
    pub capability_dependencies: Vec<CapabilityDependency>,
    pub orphan_ids: Vec<String>,
}

/// The layout's values from the map tokens (`app/styles/map-graph-tokens.css`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LayoutTokens {
    pub cap_spacing: f64,
    pub domain_clearance: f64,
    pub cluster_gap: f64,
    pub hub_clearance: f64,
    pub aspect: f64,
    pub element_pitch: f64,
    pub element_hole: f64,
    pub orphan_pitch: f64,
    pub flow_weight: f64,
    pub anchor_weight: f64,
    pub anchor_reach: f64,
    pub domain_iterations: u32,
    pub capability_iterations: u32,
    pub relax_rounds: u32,
    pub title_drop_px: f64,
    pub title_half_px: f64,
    /// The empty strip between two projects, at most a tenth of the area's width.
    pub project_channel_px: f64,
    /// The air between two small projects that stand together.
    pub project_block_air_px: f64,
    /// The least distance from a small project's mark to its domains' marks.
    pub project_held_px: f64,
}

/// A domain's name and caption block under its disc, in screen px about the domain's centre.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Title {
    pub half_width_px: f64,
    pub top_px: f64,
    pub bottom_px: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AreaPx {
    pub width: f64,
    pub height: f64,
}

/// Where the overview shows the graph: the screen area the fit fills, each domain's title block and,
/// with several projects, each project's about its mark with the air its name keeps above, the largest capability disc and the hub's own block, so members stay off all of them.
#[derive(Clone, Debug, PartialEq)]
pub struct Frame {
    pub area_px: Option<AreaPx>,
    pub titles: HashMap<String, Title>,
    /// Each domain's name row alone: what the layout keeps clear when the full blocks outgrow the area.
    pub compact_titles: Option<HashMap<String, Title>>,
    pub cap_disc_px: f64,
    pub hub_px: f64,
}

/// The title scales a picture was fitted at, in the area it was fitted to.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct FittedScales {
    pub world_per_px: f64,
    pub member_world_per_px: f64,
    pub area_width_px: Option<f64>,
    pub area_height_px: Option<f64>,
}

/// Positions a session already showed. A pinned id keeps its position and enters every pass
/// fixed; a seed only starts its domain there. `fitted_at` covers every domain when set.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Pins {
    pub positions: HashMap<String, Point>,
    /// Where a domain laid out again starts, and where a member with more elements than it was
    /// placed with stands while it still has the room.
    pub seeds: HashMap<String, Point>,
    pub compact_titles: bool,
    pub fitted_at: Option<FittedScales>,
    /// The boxes of the names on the map beside its titles: a new member stays off them where its
    /// domain's ground has other room.
    pub names: Vec<Bounds>,
}

/// A capability, or a domain's elements outside any capability (`direct`).
#[derive(Clone, Debug, PartialEq)]
pub struct Item {
    pub id: String,
    pub domain_id: String,
    pub direct: bool,
    pub element_ids: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct Cluster {
    pub domain_id: String,
    pub centre: Point,
    pub footprint: f64,
    pub items: Vec<Item>,
}

#[derive(Clone, Debug)]
pub struct FlatLayout {
    /// Every drawn concept's position, in the order the layout first placed it.
    pub positions: Vec<(String, Point)>,
    /// Every item's position, `direct` items included.
    pub item_at: Vec<(String, Point)>,
    pub clusters: Vec<Cluster>,
    pub orphan_ids: Vec<String>,
    /// The shown domains whose star has no clear place left for what is new in it: laid out again
    /// from their centres they have. Only a layout that kept a shown folder in place names any.
    pub crowded: Vec<String>,
    pub extent: Bounds,
    /// The captions rest: the full title blocks outgrew the area, or the name rows alone showed a
    /// clearly larger picture.
    pub compact_titles: bool,
    pub fitted_at: Option<FittedScales>,
}

/// The id of a domain's item holding its elements outside any capability.
pub fn direct_item_id(domain_id: &str) -> String {
    format!("{domain_id}::direct")
}

/// Ids in insertion order with last-write-wins values, as a JavaScript `Map` keeps them. O(1) a set.
#[derive(Default)]
struct OrderedPoints {
    entries: Vec<(String, Point)>,
    index: HashMap<String, usize>,
}

impl OrderedPoints {
    fn set(&mut self, id: &str, at: Point) {
        if let Some(slot) = self.index.get(id).and_then(|&k| self.entries.get_mut(k)) {
            slot.1 = at;
            return;
        }
        self.index.insert(id.to_string(), self.entries.len());
        self.entries.push((id.to_string(), at));
    }

    fn has(&self, id: &str) -> bool {
        self.index.contains_key(id)
    }
}

fn grow(bounds: &mut Bounds, p: Point, r: f64) {
    bounds.min_x = bounds.min_x.min(p.x - r);
    bounds.max_x = bounds.max_x.max(p.x + r);
    bounds.min_y = bounds.min_y.min(p.y - r);
    bounds.max_y = bounds.max_y.max(p.y + r);
}
