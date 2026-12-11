//! The organization map's one read (`docs/specs/2026-12-04-organization-map.md`): the folder's
//! graph from `organization_documents`, laid out by unit by `map_layout::layout_by_unit`, with the
//! positions the screen already shows held where they are, and what each unit's hub captions.

use std::collections::{HashMap, HashSet};

use map_layout::{
    layout_by_unit, Point, TitleSide, TitleSize, UnitLayout, UnitLayoutDocument, UnitLayoutInput,
    UnitLayoutLink, UnitPlace,
};
use name_match::{NameQuery, NodeNames};
use organization_documents::{
    organization_graph, read_folder, ways_between, DocumentType, OrganizationGraph,
    OrganizationLink, Ways, HOME_RELATIONS, PART_OF,
};
use serde::{Deserialize, Serialize};

use super::open;
use crate::coded_error::coded;
use crate::open_vault::pool::{run_on, Pool};

/// An end of a way names no document of the folder (it was removed or renamed since the map read).
const WAY_UNKNOWN_END: &str = "organization-way-unknown-end";
/// The most rows Find lists.
const FIND_ROWS_MAX: usize = 8;

/// A mark's radius by how many lines meet it, as the map draws it: the least
/// (`--organization-map-node-radius`) times the step ratio (`--organization-map-node-step-ratio`)
/// once per doubling of its lines, from two, up to three steps.
const MARK_RADIUS_PX: f64 = 14.0;
const MARK_STEP_RATIO: f64 = 1.26;
const MARK_STEPS: u32 = 3;
/// The least radius of a hub's mark: a top-level unit's and a child unit's.
const TOP_HUB_RADIUS_PX: f64 = 28.0;
const CHILD_HUB_RADIUS_PX: f64 = 22.0;
/// How far the widest outline reaches past its radius: a diamond's rounded tip, 1.15 times; a
/// rounded square's corner reaches 1.11 and a disc 1.
const OUTLINE_REACH: f64 = 1.15;
/// The past-due ring outside a commitment's mark, and a clear pixel or two around every mark.
const PAST_DUE_RING_PX: f64 = 4.5;
const MARK_PAD_PX: f64 = 2.0;
/// A title's width estimated at the map's label size, 11 px: a character from U+1100 on (Hangul,
/// kana, CJK) is wide, every other narrow, plus a little padding. Titles wider than the cap are
/// cut short where drawn.
const LABEL_PX: f64 = 11.0;
const NARROW_CHARACTER_PX: f64 = 6.2;
const WIDE_CHARACTER_PX: f64 = 11.0;
const TITLE_PAD_PX: f64 = 4.0;
const TITLE_WIDTH_CAP_PX: f64 = 160.0;
/// One line of a title or a caption.
const LINE_PX: f64 = 16.0;
/// A hub's block under its mark: its title at a top-level or a child unit's size, then a caption
/// line about as wide as "Documents 15 · Differ 2 · Past due 1".
const TOP_HUB_TITLE_PX: f64 = 21.0;
const CHILD_HUB_TITLE_PX: f64 = 15.0;
const HUB_TITLE_GAP_PX: f64 = 3.0;
const CAPTION_WIDTH_PX: f64 = 160.0;
const HUB_TITLE_WIDTH_CAP_PX: f64 = 320.0;
/// A held coordinate larger than this in magnitude, or not a number, is dropped before layout: the
/// map is never that wide, and a value near `f64::MAX` would overflow the layout's arithmetic.
const HELD_LIMIT_PX: f64 = 1e7;

/// A position the screen shows a document at, which the layout keeps.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub(crate) struct HeldPosition {
    slug: String,
    x: f64,
    y: f64,
}

/// Where the layout keeps room for a document's title: beside its mark, facing away from its hub,
/// or under it (a hub's title and caption).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum MapTitleSide {
    Right,
    Left,
    Below,
}

impl From<TitleSide> for MapTitleSide {
    fn from(side: TitleSide) -> Self {
        match side {
            TitleSide::Right => Self::Right,
            TitleSide::Left => Self::Left,
            TitleSide::Below => Self::Below,
        }
    }
}

/// How many documents of each type a unit's subtree holds.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub(crate) struct TypeCounts {
    unit: usize,
    role: usize,
    system: usize,
    work: usize,
    decision: usize,
    commitment: usize,
    goal: usize,
}

impl TypeCounts {
    fn add(&mut self, kind: DocumentType) {
        let count = match kind {
            DocumentType::Unit => &mut self.unit,
            DocumentType::Role => &mut self.role,
            DocumentType::System => &mut self.system,
            DocumentType::Work => &mut self.work,
            DocumentType::Decision => &mut self.decision,
            DocumentType::Commitment => &mut self.commitment,
            DocumentType::Goal => &mut self.goal,
        };
        *count += 1;
    }
}

/// What a unit's hub captions. Its subtree is every document whose home is the unit or a unit
/// below it (by `part_of`), other than the unit itself; a child unit is in it as a unit.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MapUnit {
    /// The unit the first standing `part_of` names, when that is a unit of the folder.
    parent: Option<String>,
    subtree: TypeCounts,
    /// Documents of the subtree with a line leaving them whose accounts differ.
    differs: usize,
    /// Documents of the subtree with a relation the folder expects and nobody answered.
    not_known: usize,
    past_due: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MapDocument {
    slug: String,
    #[serde(rename = "type")]
    kind: DocumentType,
    title: String,
    x: f64,
    y: f64,
    home: Option<String>,
    not_known: Vec<String>,
    past_due: bool,
    /// How many lines meet the document.
    degree: usize,
    title_side: MapTitleSide,
    /// The top-level unit whose band the document stands in: the topmost unit above its home by
    /// `part_of` (a unit's own when it has no parent); none without a home. The map lights each
    /// family as one place and draws a line between two families faint.
    family: Option<String>,
    /// The group the layout stood the document in: its family, or the loose group of documents
    /// with no home round a seat (`map_layout::PlacedDocument::group`); none for a document
    /// standing alone. In a folder with many lines between groups the map rests only the lines
    /// inside one.
    group: Option<String>,
    /// A unit's parent and what its hub captions; absent on every other document.
    #[serde(skip_serializing_if = "Option::is_none")]
    unit: Option<MapUnit>,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MapExtent {
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct OrganizationMap {
    documents: Vec<MapDocument>,
    links: Vec<OrganizationLink>,
    extent: MapExtent,
}

fn title_width(title: &str, size_px: f64, cap_px: f64) -> f64 {
    let at_label_size = title
        .chars()
        .map(|character| {
            if character >= '\u{1100}' {
                WIDE_CHARACTER_PX
            } else {
                NARROW_CHARACTER_PX
            }
        })
        .sum::<f64>();
    (at_label_size * size_px / LABEL_PX + TITLE_PAD_PX).min(cap_px)
}

/// The room a title takes: one line at the label size beside a document's mark; a hub's title at
/// its unit's size over a caption line under a unit's.
fn title_size(title: &str, kind: DocumentType, top_level: bool) -> TitleSize {
    if kind != DocumentType::Unit {
        return TitleSize {
            width: title_width(title, LABEL_PX, TITLE_WIDTH_CAP_PX),
            height: LINE_PX,
        };
    }
    let size = if top_level {
        TOP_HUB_TITLE_PX
    } else {
        CHILD_HUB_TITLE_PX
    };
    TitleSize {
        width: title_width(title, size, HUB_TITLE_WIDTH_CAP_PX).max(CAPTION_WIDTH_PX),
        height: size + HUB_TITLE_GAP_PX + LINE_PX,
    }
}

/// How far a document's mark reaches from its centre: its radius by its lines (a hub's at least
/// its unit's least), times the widest outline's reach, its past-due ring and a pad.
fn mark_reach(kind: DocumentType, degree: usize, top_level: bool, past_due: bool) -> f64 {
    let step = if degree < 2 {
        0
    } else {
        degree.ilog2().min(MARK_STEPS)
    };
    let mut radius = MARK_RADIUS_PX * (0..step).fold(1.0, |r, _| r * MARK_STEP_RATIO);
    if kind == DocumentType::Unit {
        radius = radius.max(if top_level {
            TOP_HUB_RADIUS_PX
        } else {
            CHILD_HUB_RADIUS_PX
        });
    }
    radius * OUTLINE_REACH + MARK_PAD_PX + if past_due { PAST_DUE_RING_PX } else { 0.0 }
}

/// How near its hub a member stands: a role nearest, then what is used, done, decided, promised
/// and wanted.
fn rank(kind: DocumentType) -> u8 {
    match kind {
        DocumentType::Unit | DocumentType::Role => 0,
        DocumentType::System => 1,
        DocumentType::Work => 2,
        DocumentType::Decision => 3,
        DocumentType::Commitment => 4,
        DocumentType::Goal => 5,
    }
}

/// Each unit's parent: the first standing `part_of` it says that names a unit of the graph.
fn parents(graph: &OrganizationGraph) -> HashMap<&str, &str> {
    let units: HashSet<&str> = graph
        .nodes
        .iter()
        .filter(|node| node.kind == DocumentType::Unit)
        .map(|node| node.slug.as_str())
        .collect();
    let mut parent: HashMap<&str, &str> = HashMap::new();
    for link in &graph.links {
        if link.says == "part_of"
            && units.contains(link.from.as_str())
            && units.contains(link.to.as_str())
        {
            parent.entry(link.from.as_str()).or_insert(link.to.as_str());
        }
    }
    parent
}

/// Each unit's caption facts. A document counts toward its home and every unit above it, each
/// once however the parents loop. O(N · depth).
fn unit_facts(graph: &OrganizationGraph, parent: &HashMap<&str, &str>) -> HashMap<String, MapUnit> {
    let differs: HashSet<&str> = graph
        .links
        .iter()
        .filter(|link| link.differs)
        .map(|link| link.from.as_str())
        .collect();
    let mut facts: HashMap<String, MapUnit> = graph
        .nodes
        .iter()
        .filter(|node| node.kind == DocumentType::Unit)
        .map(|node| {
            (
                node.slug.clone(),
                MapUnit {
                    parent: parent.get(node.slug.as_str()).map(|p| p.to_string()),
                    subtree: TypeCounts::default(),
                    differs: 0,
                    not_known: 0,
                    past_due: 0,
                },
            )
        })
        .collect();
    for node in &graph.nodes {
        let mut seen: HashSet<&str> = HashSet::new();
        let mut above = node.home.as_deref();
        while let Some(unit) = above {
            if !seen.insert(unit) {
                break;
            }
            if unit != node.slug {
                if let Some(fact) = facts.get_mut(unit) {
                    fact.subtree.add(node.kind);
                    fact.differs += usize::from(differs.contains(node.slug.as_str()));
                    fact.not_known += usize::from(!node.not_known.is_empty());
                    fact.past_due += usize::from(node.past_due);
                }
            }
            above = parent.get(unit).copied();
        }
    }
    facts
}

/// The top-level unit above `home`: its parents followed until one has none, or until the walk
/// comes back to a unit it passed (then the last unit before the loop). O(depth).
fn family_of<'a>(home: Option<&'a str>, parent: &HashMap<&'a str, &'a str>) -> Option<&'a str> {
    let mut unit = home?;
    let mut seen: HashSet<&str> = HashSet::from([unit]);
    while let Some(&above) = parent.get(unit) {
        if !seen.insert(above) {
            break;
        }
        unit = above;
    }
    Some(unit)
}

/// The document each document with no home stands with on the map: the holder its first home
/// relation names (a role in no unit), else the work its first `part_of` names. Its `home` is
/// unchanged. O(L).
fn seats(graph: &OrganizationGraph) -> HashMap<&str, &str> {
    let kinds: HashMap<&str, DocumentType> = graph
        .nodes
        .iter()
        .map(|node| (node.slug.as_str(), node.kind))
        .collect();
    let homeless: HashSet<&str> = graph
        .nodes
        .iter()
        .filter(|node| node.home.is_none() && node.kind != DocumentType::Unit)
        .map(|node| node.slug.as_str())
        .collect();
    let mut holder: HashMap<&str, &str> = HashMap::new();
    let mut whole: HashMap<&str, &str> = HashMap::new();
    for link in graph
        .links
        .iter()
        .filter(|link| homeless.contains(link.from.as_str()))
    {
        if HOME_RELATIONS.contains(&link.says.as_str()) {
            holder.entry(&link.from).or_insert(&link.to);
        } else if link.says == PART_OF && kinds.get(link.to.as_str()) == Some(&DocumentType::Work) {
            whole.entry(&link.from).or_insert(&link.to);
        }
    }
    for (from, to) in whole {
        holder.entry(from).or_insert(to);
    }
    holder
}

/// `layout` when every coordinate in it is a finite number; otherwise an error, so the map never
/// sends a `null` coordinate.
fn finite(layout: UnitLayout) -> Result<UnitLayout, String> {
    let extent = [
        layout.extent.min_x,
        layout.extent.min_y,
        layout.extent.max_x,
        layout.extent.max_y,
    ];
    if layout
        .documents
        .iter()
        .flat_map(|document| [document.at.x, document.at.y])
        .chain(extent)
        .all(f64::is_finite)
    {
        Ok(layout)
    } else {
        Err("The map's layout gave a position that is not a number.".to_string())
    }
}

fn usable(position: &HeldPosition) -> bool {
    [position.x, position.y]
        .iter()
        .all(|value| value.is_finite() && value.abs() <= HELD_LIMIT_PX)
}

/// `graph` placed, keeping every `held` position whose slug is still a document and whose
/// coordinates are usable. Fails, rather than send a coordinate that is not a finite number.
fn place(graph: OrganizationGraph, held: &[HeldPosition]) -> Result<OrganizationMap, String> {
    let mut degree: HashMap<&str, usize> = HashMap::new();
    for link in &graph.links {
        *degree.entry(link.from.as_str()).or_default() += 1;
        *degree.entry(link.to.as_str()).or_default() += 1;
    }
    let degree_of = |slug: &str| degree.get(slug).copied().unwrap_or_default();
    let parent = parents(&graph);
    let mut facts = unit_facts(&graph, &parent);
    let seat = seats(&graph);
    let input = UnitLayoutInput {
        documents: graph
            .nodes
            .iter()
            .map(|node| {
                let top_level = !parent.contains_key(node.slug.as_str());
                UnitLayoutDocument {
                    id: node.slug.clone(),
                    place: if node.kind == DocumentType::Unit {
                        UnitPlace::Hub {
                            parent: parent.get(node.slug.as_str()).map(|p| p.to_string()),
                        }
                    } else {
                        UnitPlace::Member {
                            home: node.home.clone(),
                            rank: rank(node.kind),
                            stands_with: seat.get(node.slug.as_str()).map(|s| s.to_string()),
                        }
                    },
                    mark: mark_reach(node.kind, degree_of(&node.slug), top_level, node.past_due),
                    title: title_size(&node.title, node.kind, top_level),
                }
            })
            .collect(),
        links: graph
            .links
            .iter()
            .map(|link| UnitLayoutLink {
                from: link.from.clone(),
                to: link.to.clone(),
            })
            .collect(),
        held: held
            .iter()
            .filter(|position| usable(position))
            .map(|position| {
                (
                    position.slug.clone(),
                    Point {
                        x: position.x,
                        y: position.y,
                    },
                )
            })
            .collect(),
    };
    let layout = finite(layout_by_unit(&input))?;
    let at: HashMap<&str, (Point, TitleSide, Option<&str>)> = layout
        .documents
        .iter()
        .map(|placed| {
            (
                placed.id.as_str(),
                (placed.at, placed.title, placed.group.as_deref()),
            )
        })
        .collect();
    let documents = graph
        .nodes
        .iter()
        .map(|node| {
            let (position, side, group) = at.get(node.slug.as_str()).copied().unwrap_or((
                Point { x: 0.0, y: 0.0 },
                TitleSide::Right,
                None,
            ));
            MapDocument {
                slug: node.slug.clone(),
                kind: node.kind,
                title: node.title.clone(),
                x: position.x,
                y: position.y,
                home: node.home.clone(),
                not_known: node.not_known.clone(),
                past_due: node.past_due,
                degree: degree_of(&node.slug),
                title_side: side.into(),
                family: family_of(node.home.as_deref(), &parent).map(str::to_string),
                group: group.map(str::to_string),
                unit: facts.remove(&node.slug),
            }
        })
        .collect();
    Ok(OrganizationMap {
        documents,
        extent: MapExtent {
            min_x: layout.extent.min_x,
            min_y: layout.extent.min_y,
            max_x: layout.extent.max_x,
            max_y: layout.extent.max_y,
        },
        links: graph.links,
    })
}

/// The organization map of the granted folder at `root_path` on `today`, keeping each `held`
/// position (a slug that is no longer a document is ignored). The folder is read and placed on the
/// read pool; only a folder that is not granted or cannot be opened, or a layout that gives a
/// coordinate that is not a finite number, fails the call.
#[tauri::command]
pub(crate) async fn organization_map(
    root_path: String,
    today: String,
    held: Vec<HeldPosition>,
) -> Result<OrganizationMap, String> {
    let vault = open(&root_path)?;
    run_on(Pool::Read, move || {
        Ok(place(
            organization_graph(&read_folder(&vault), &today),
            &held,
        ))
    })
    .await?
}

/// Every shortest way between the documents `from` and `to` of the granted folder at `root_path` on
/// `today` (`docs/specs/2026-12-05-organization-map-questions.md`, "The way"). An end that is not a
/// document of the folder is refused with its slug.
#[tauri::command]
pub(crate) async fn organization_map_ways(
    root_path: String,
    today: String,
    from: String,
    to: String,
) -> Result<Ways, String> {
    let vault = open(&root_path)?;
    run_on(Pool::Read, move || {
        Ok(ways_between(
            &organization_graph(&read_folder(&vault), &today),
            &from,
            &to,
        )
        .map_err(|unknown| coded(WAY_UNKNOWN_END, unknown.0)))
    })
    .await?
}

/// A document Find may list: the map holds the documents, so Find reads no file.
#[derive(Debug, Clone, Deserialize)]
pub(crate) struct FindCandidate {
    slug: String,
    title: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub(crate) struct FoundDocument {
    slug: String,
    /// 7 the whole title to 3 Hangul typed in progress or by initials (`name_match::NameTier`).
    score: u8,
}

/// The documents whose title matches `query` by the app's name matcher, best first: the stronger
/// match, then the shorter title, then the map's order; at most [`FIND_ROWS_MAX`]. O(n · |title|).
fn find_documents(query: &str, candidates: &[FindCandidate]) -> Vec<FoundDocument> {
    let query = NameQuery::new(query);
    let mut found: Vec<(u8, usize, usize, &FindCandidate)> = candidates
        .iter()
        .enumerate()
        .filter_map(|(at, candidate)| {
            let names = NodeNames::new(&candidate.title, None, std::iter::empty());
            let found = names.find(&query)?;
            Some((
                found.tier.score(),
                candidate.title.chars().count(),
                at,
                candidate,
            ))
        })
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
    found
        .into_iter()
        .take(FIND_ROWS_MAX)
        .map(|(score, _, _, candidate)| FoundDocument {
            slug: candidate.slug.clone(),
            score,
        })
        .collect()
}

/// Find on the organization map: the map's `documents` whose title matches `query`, best first.
/// Pure: no file is read, so it answers within a keystroke on the main thread.
#[tauri::command]
pub(crate) fn organization_map_find(
    query: String,
    documents: Vec<FindCandidate>,
) -> Vec<FoundDocument> {
    find_documents(&query, &documents)
}

#[cfg(test)]
mod tests {
    use organization_documents::OrganizationNode;

    use super::*;

    fn node(slug: &str, kind: DocumentType, home: Option<&str>) -> OrganizationNode {
        OrganizationNode {
            slug: slug.to_string(),
            kind,
            title: slug.to_string(),
            home: home.map(str::to_string),
            not_known: Vec::new(),
            past_due: false,
        }
    }

    const TEAM: &str = "organization/units/team";
    const LEAD: &str = "organization/roles/lead";
    const WORK: &str = "organization/work/claims";

    fn graph() -> OrganizationGraph {
        let link = |from: &str, says: &str, to: &str| OrganizationLink {
            from: from.to_string(),
            says: says.to_string(),
            to: to.to_string(),
            bases: Vec::new(),
            differs: false,
        };
        OrganizationGraph {
            nodes: vec![
                node(LEAD, DocumentType::Role, Some(TEAM)),
                node(TEAM, DocumentType::Unit, Some(TEAM)),
                node(WORK, DocumentType::Work, Some(TEAM)),
            ],
            links: vec![link(LEAD, "in", TEAM), link(WORK, "done_by", LEAD)],
        }
    }

    fn held(slug: &str, x: f64, y: f64) -> HeldPosition {
        HeldPosition {
            slug: slug.to_string(),
            x,
            y,
        }
    }

    #[test]
    fn a_document_with_no_home_stands_with_its_holder_else_the_work_it_is_part_of() {
        let link = |from: &str, says: &str, to: &str| OrganizationLink {
            from: from.to_string(),
            says: says.to_string(),
            to: to.to_string(),
            bases: Vec::new(),
            differs: false,
        };
        let clerk = "organization/roles/clerk";
        let step = "organization/work/step";
        let held = "organization/work/held";
        let choice = "organization/decisions/choice";
        let mut graph = graph();
        graph.nodes.extend([
            node(clerk, DocumentType::Role, None),
            node(step, DocumentType::Work, None),
            node(held, DocumentType::Work, None),
            node(choice, DocumentType::Decision, None),
        ]);
        graph.links.extend([
            link(step, "part_of", WORK),
            link(held, "part_of", WORK),
            link(held, "done_by", clerk),
            link(choice, "about", WORK),
            link(WORK, "part_of", step),
        ]);
        let mut seated: Vec<(&str, &str)> = seats(&graph).into_iter().collect();
        seated.sort_unstable();
        assert_eq!(seated, [(held, clerk), (step, WORK)]);

        let map = place(graph, &[]).expect("placed");
        let home_of = |slug: &str| {
            map.documents
                .iter()
                .find(|document| document.slug == slug)
                .map(|document| document.home.clone())
        };
        assert_eq!(
            home_of(step),
            Some(None),
            "a seat leaves the home unchanged"
        );
        assert_eq!(home_of(WORK), Some(Some(TEAM.to_string())));
    }

    #[test]
    fn a_document_counts_every_line_that_meets_it_at_either_end() {
        let map = place(graph(), &[]).expect("placed");
        let degrees: Vec<(&str, usize)> = map
            .documents
            .iter()
            .map(|document| (document.slug.as_str(), document.degree))
            .collect();
        assert_eq!(degrees, [(LEAD, 2), (TEAM, 1), (WORK, 1)]);
    }

    #[test]
    fn a_title_is_estimated_from_its_characters_and_a_hubs_block_holds_a_caption_line() {
        let three_wide_two_narrow = 3.0 * WIDE_CHARACTER_PX + 2.0 * NARROW_CHARACTER_PX;
        let beside = title_size("\u{BCF4}\u{C0C1}\u{D300} A", DocumentType::Role, true);
        assert!((beside.width - (three_wide_two_narrow + TITLE_PAD_PX)).abs() < 1e-9);
        assert_eq!(beside.height, LINE_PX);
        let long = title_size(&"\u{BCF4}".repeat(40), DocumentType::Work, true);
        assert_eq!(long.width, TITLE_WIDTH_CAP_PX);
        let top = title_size("HR", DocumentType::Unit, true);
        assert_eq!(top.width, CAPTION_WIDTH_PX);
        assert_eq!(top.height, TOP_HUB_TITLE_PX + HUB_TITLE_GAP_PX + LINE_PX);
        let child = title_size(&"W".repeat(30), DocumentType::Unit, false);
        let thirty_narrow = 30.0 * NARROW_CHARACTER_PX * CHILD_HUB_TITLE_PX / LABEL_PX;
        assert!((child.width - (thirty_narrow + TITLE_PAD_PX)).abs() < 1e-9);
    }

    #[test]
    fn a_mark_reaches_its_outline_at_its_size_step_and_a_hub_at_least_its_units_size() {
        let reach = |radius: f64| radius * OUTLINE_REACH + MARK_PAD_PX;
        assert_eq!(mark_reach(DocumentType::Role, 1, true, false), reach(14.0));
        assert_eq!(
            mark_reach(DocumentType::Work, 4, true, false),
            reach(14.0 * 1.26 * 1.26)
        );
        assert_eq!(
            mark_reach(DocumentType::Commitment, 100, true, true),
            reach(14.0 * 1.26 * 1.26 * 1.26) + PAST_DUE_RING_PX
        );
        assert_eq!(mark_reach(DocumentType::Unit, 0, true, false), reach(28.0));
        assert_eq!(mark_reach(DocumentType::Unit, 0, false, false), reach(22.0));
    }

    #[test]
    fn a_unit_carries_its_parent_and_what_its_subtree_holds_and_no_other_document_does() {
        const DEPARTMENT: &str = "organization/units/department";
        const OTHER: &str = "organization/units/other";
        const LATE: &str = "organization/commitments/late";
        let link = |from: &str, says: &str, to: &str, differs: bool| OrganizationLink {
            from: from.to_string(),
            says: says.to_string(),
            to: to.to_string(),
            bases: Vec::new(),
            differs,
        };
        let mut late = node(LATE, DocumentType::Commitment, Some(TEAM));
        late.past_due = true;
        let mut work = node(WORK, DocumentType::Work, Some(TEAM));
        work.not_known = vec!["uses".to_string()];
        let graph = OrganizationGraph {
            nodes: vec![
                node(DEPARTMENT, DocumentType::Unit, Some(DEPARTMENT)),
                node(LEAD, DocumentType::Role, Some(TEAM)),
                late,
                node(OTHER, DocumentType::Unit, Some(OTHER)),
                node(TEAM, DocumentType::Unit, Some(TEAM)),
                work,
            ],
            links: vec![
                link(TEAM, "part_of", DEPARTMENT, false),
                link(OTHER, "part_of", "organization/units/gone", false),
                link(LEAD, "in", TEAM, false),
                link(WORK, "done_by", LEAD, true),
                link(LATE, "promised_by", LEAD, false),
            ],
        };
        let map = place(graph, &[]).expect("placed");
        let unit = |slug: &str| {
            map.documents
                .iter()
                .find(|document| document.slug == slug)
                .and_then(|document| document.unit.clone())
        };
        let team = unit(TEAM).expect("a unit carries its facts");
        assert_eq!(team.parent.as_deref(), Some(DEPARTMENT));
        assert_eq!(
            team.subtree,
            TypeCounts {
                role: 1,
                work: 1,
                commitment: 1,
                ..TypeCounts::default()
            }
        );
        assert_eq!((team.differs, team.not_known, team.past_due), (1, 1, 1));
        let department = unit(DEPARTMENT).expect("a unit carries its facts");
        assert_eq!(department.parent, None);
        assert_eq!(
            department.subtree,
            TypeCounts {
                unit: 1,
                role: 1,
                work: 1,
                commitment: 1,
                ..TypeCounts::default()
            }
        );
        assert_eq!(
            (
                department.differs,
                department.not_known,
                department.past_due
            ),
            (1, 1, 1)
        );
        // A parent that is not a unit of the folder is none.
        assert_eq!(unit(OTHER).expect("a unit").parent, None);
        // Each document stands in its top-level unit's family; a unit with no parent is its own.
        let family = |slug: &str| {
            map.documents
                .iter()
                .find(|document| document.slug == slug)
                .and_then(|document| document.family.clone())
        };
        for slug in [DEPARTMENT, TEAM, LEAD, WORK, LATE] {
            assert_eq!(family(slug).as_deref(), Some(DEPARTMENT), "{slug}");
        }
        assert_eq!(family(OTHER).as_deref(), Some(OTHER));
        assert!(unit(LEAD).is_none() && unit(WORK).is_none());
        let sides: Vec<(&str, MapTitleSide)> = map
            .documents
            .iter()
            .map(|document| (document.slug.as_str(), document.title_side))
            .collect();
        assert!(sides
            .iter()
            .all(|(slug, side)| { slug.contains("/units/") == (*side == MapTitleSide::Below) }));
        let json = serde_json::to_value(&map).expect("serialised");
        assert!(json["documents"][1].get("unit").is_none());
        assert_eq!(json["documents"][0]["unit"]["notKnown"], 1);
        assert_eq!(json["documents"][0]["titleSide"], "below");
    }

    #[test]
    fn a_family_is_the_top_unit_above_a_home_and_a_loop_stops_where_it_comes_back() {
        let parent: HashMap<&str, &str> =
            HashMap::from([("a", "b"), ("b", "c"), ("x", "y"), ("y", "x")]);
        assert_eq!(family_of(Some("a"), &parent), Some("c"));
        assert_eq!(family_of(Some("c"), &parent), Some("c"));
        assert_eq!(family_of(Some("x"), &parent), Some("y"));
        assert_eq!(family_of(None, &parent), None);
    }

    /// The fixture folder's whole map on its day is the bridge stub's answer
    /// (`tests/e2e/organization/fixture-map.json`). `ATLAS_WRITE_FIXTURE_MAP=1` rewrites the file.
    #[test]
    fn the_fixture_folders_map_is_the_bridge_stubs_answer() {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        let folder = root.join("crates/organization-documents/tests/fixtures/folder");
        let vault = confined_files::VaultRoot::open(&folder).expect("fixture folder opened");
        let map =
            place(organization_graph(&read_folder(&vault), "2026-11-25"), &[]).expect("placed");
        let answer = serde_json::to_value(&map).expect("serialised");
        let text = serde_json::to_string_pretty(&answer).expect("printed") + "\n";
        if std::env::var_os("ATLAS_WRITE_FIXTURE_MAP").is_some() {
            let file = root.join("../tests/e2e/organization/fixture-map.json");
            std::fs::write(&file, &text).expect("fixture map written");
        }
        // Compared as text, so every coordinate is the same double to the last digit.
        assert_eq!(
            text,
            include_str!("../../../tests/e2e/organization/fixture-map.json")
        );
    }

    #[test]
    fn a_held_document_stays_exactly_where_it_was_and_a_held_slug_that_is_gone_changes_nothing() {
        let kept = place(graph(), &[held(LEAD, 123.456_789, -98.7)]).expect("placed");
        let lead = &kept.documents[0];
        assert_eq!((lead.x, lead.y), (123.456_789, -98.7));
        let with_a_gone_slug = place(
            graph(),
            &[
                held(LEAD, 123.456_789, -98.7),
                held("organization/roles/gone", 0.0, 0.0),
            ],
        )
        .expect("placed");
        assert_eq!(with_a_gone_slug, kept);
    }

    #[test]
    fn a_held_position_that_is_not_a_usable_number_is_dropped_and_every_coordinate_sent_is_finite()
    {
        let unheld = place(graph(), &[]).expect("placed");
        for bad in [f64::NAN, f64::INFINITY, f64::MAX, -2e7] {
            let map =
                place(graph(), &[held(LEAD, bad, 1.0), held(WORK, 1.0, bad)]).expect("placed");
            assert_eq!(map, unheld, "a held {bad} changed the map");
        }
        let kept = place(graph(), &[held(LEAD, 9e6, -9e6)]).expect("placed");
        assert_eq!((kept.documents[0].x, kept.documents[0].y), (9e6, -9e6));
        for document in &kept.documents {
            assert!(document.x.is_finite() && document.y.is_finite());
        }
    }

    #[test]
    fn a_folder_holding_only_its_template_and_log_answers_an_empty_map() {
        let root_temp = tempfile::tempdir().expect("a temporary folder");
        let root = root_temp.path().join("atlas-organization-map-empty");
        let organization = root.join("organization");
        std::fs::create_dir_all(&organization).expect("folder made");
        std::fs::write(
            organization.join("_template.md"),
            "---\ntype: role\ntitle: Template\n---\n",
        )
        .expect("template written");
        std::fs::write(organization.join("_log.md"), "# Read log\n").expect("log written");
        let vault = confined_files::VaultRoot::open(&root).expect("folder opened");
        let map = place(organization_graph(&read_folder(&vault), "2026-12-05"), &[]);
        std::fs::remove_dir_all(&root).expect("folder removed");
        let map = map.expect("an empty folder is not a failure");
        assert!(map.documents.is_empty() && map.links.is_empty());
        assert_eq!(
            [
                map.extent.min_x,
                map.extent.min_y,
                map.extent.max_x,
                map.extent.max_y
            ],
            [0.0; 4]
        );
    }

    #[test]
    fn a_layout_with_a_coordinate_that_is_not_finite_is_an_error_not_a_null() {
        let layout = |at: Point, max_x: f64| UnitLayout {
            documents: vec![map_layout::PlacedDocument {
                id: LEAD.to_string(),
                at,
                title: TitleSide::Right,
                group: None,
            }],
            groups: Vec::new(),
            extent: map_layout::Bounds {
                min_x: -1.0,
                min_y: -1.0,
                max_x,
                max_y: 1.0,
            },
        };
        assert!(finite(layout(Point { x: 0.5, y: -0.5 }, 1.0)).is_ok());
        for bad in [f64::NAN, f64::INFINITY] {
            assert!(finite(layout(Point { x: 0.5, y: bad }, 1.0)).is_err());
            assert!(finite(layout(Point { x: bad, y: 0.5 }, 1.0)).is_err());
            assert!(finite(layout(Point { x: 0.5, y: 0.5 }, bad)).is_err());
        }
    }

    fn candidates(titles: &[&str]) -> Vec<FindCandidate> {
        titles
            .iter()
            .enumerate()
            .map(|(at, title)| FindCandidate {
                slug: format!("organization/work/{at}"),
                title: title.to_string(),
            })
            .collect()
    }

    fn found_titles<'a>(query: &str, titles: &[&'a str]) -> Vec<&'a str> {
        find_documents(query, &candidates(titles))
            .iter()
            .map(|found| {
                let at: usize = found.slug.rsplit('/').next().unwrap().parse().unwrap();
                titles[at]
            })
            .collect()
    }

    #[test]
    fn find_lists_the_whole_title_then_a_prefix_then_a_part_and_drops_what_does_not_match() {
        let titles = ["Claims database", "Refund claims", "Claims", "Ledger"];
        assert_eq!(
            found_titles("claims", &titles),
            ["Claims", "Claims database", "Refund claims"]
        );
        assert!(found_titles("vendor", &titles).is_empty());
        assert!(found_titles("   ", &titles).is_empty());
    }

    #[test]
    fn find_matches_hangul_typed_in_progress_and_by_initials() {
        let titles = [
            "\u{BCF4}\u{C0C1}\u{D300}",
            "\u{C815}\u{BCF4}\u{C2DC}\u{C2A4}\u{D15C}\u{D300}",
            "\u{C7AC}\u{BB34}\u{D300}",
        ];
        assert_eq!(
            found_titles("\u{BCF4}\u{C0AC}", &titles),
            ["\u{BCF4}\u{C0C1}\u{D300}"]
        );
        assert_eq!(
            found_titles("\u{3148}\u{3142}", &titles),
            ["\u{C815}\u{BCF4}\u{C2DC}\u{C2A4}\u{D15C}\u{D300}"]
        );
    }

    #[test]
    fn find_lists_at_most_eight_rows_shorter_titles_first_among_equals() {
        let titles: Vec<String> = (0..12)
            .map(|at| format!("Team {}", "x".repeat(12 - at)))
            .collect();
        let names: Vec<&str> = titles.iter().map(String::as_str).collect();
        let found = found_titles("team", &names);
        assert_eq!(found.len(), FIND_ROWS_MAX);
        assert_eq!(found[0], "Team x");
    }
}
