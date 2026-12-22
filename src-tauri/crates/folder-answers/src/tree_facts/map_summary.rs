//! A folder's last map, small enough to keep beside its recent-folder record: the kinds of some
//! concepts, the tree that holds them, some relations, and the biggest domains with their names
//! and totals. The first screen draws a folder nobody opened yet from it
//! (`src/shared/lib/vault-folder/map-summary.ts` reads it back).

#![expect(
    clippy::indexing_slicing,
    reason = "every index is a position in `Drawable::concepts`, and each list is made that long"
)]

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::sync::Arc;

use answer_format::whitespace::trim;
use icu_properties::CodePointMapData;
use icu_properties::props::GeneralCategory;
use open_folder::{ConceptRow, RelationRow, RelationType};

use super::reading::relation_kind;
use crate::FolderRows;
use folder_views::RelationKind;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::schema::MAP_KINDS;

/// The version of the stored shape.
const FORMAT: u32 = 2;
/// At most this many concepts are drawn.
const MAX_NODES: usize = 200;
const MAX_EDGES: usize = 300;
/// First-ring domains whose names and totals are kept, the biggest first; each is drawn an island.
const MAX_HOLDERS: usize = 24;
/// Characters of a name at first, then each step down before relations are dropped.
const LABEL_CHARS: usize = 24;
const SHORTER_LABELS: [usize; 3] = [16, 10, 6];
/// The whole stored value as JSON, in bytes.
const MAX_BYTES: usize = 4096;
/// Relations dropped at a time once the names are as short as they go.
const EDGES_DROPPED: usize = 20;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct VaultMapSummary {
    #[cfg_attr(feature = "typescript", ts(type = "2"))]
    pub format: u32,
    /// Every concept of the folder, drawn or not.
    pub counts: MapKindCounts,
    /// One byte a concept, its kind's place in `MAP_CONCEPT_KINDS`, as base64.
    pub nodes: String,
    /// Two bytes a line, the places of its ends in `nodes`, as base64; the first `tree` lines are
    /// the containment tree, the holder first.
    pub edges: String,
    pub tree: u32,
    /// The name of each domain of the first ring, by its place in `nodes`.
    pub labels: Vec<(u32, String)>,
    /// The same names in each language the map writes them in (`display_<locale>`), only where one
    /// differs from the name in `labels`.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    #[cfg_attr(
        feature = "typescript",
        ts(optional, as = "Option<BTreeMap<String, Vec<(u32, String)>>>")
    )]
    pub localized: BTreeMap<String, Vec<(u32, String)>>,
    /// How many concepts each of them holds in the folder, drawn or not.
    pub held: Vec<(u32, u32)>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
pub struct MapKindCounts {
    pub project: u32,
    pub domain: u32,
    pub capability: u32,
    pub element: u32,
}

/// The concepts the picture chooses from, in the order of their slugs, and who holds each.
struct Drawable<'a> {
    concepts: Vec<&'a ConceptRow>,
    parent: Vec<Option<usize>>,
    children: Vec<Vec<usize>>,
    /// Every other relation between two of them, the ones a note depends on first.
    lines: Vec<(usize, usize)>,
}

/// O(concepts log concepts + relations).
pub(crate) fn map_summary(folder: &FolderRows) -> VaultMapSummary {
    let drawable = Drawable::of(folder);
    let Drawable {
        concepts,
        parent,
        children,
        lines,
    } = &drawable;
    let hub = drawable.hub();
    let top = drawable.top(hub);
    let first_ring: Vec<usize> = hub
        .iter()
        .flat_map(|&hub| children[hub].iter().copied())
        .chain(top.iter().copied())
        .collect();
    let sizes = subtree_sizes(&first_ring, children);
    let holders = biggest_domains(&first_ring, &sizes, concepts);
    let kept = kept_concepts(hub, &holders, &first_ring, children);
    let place: HashMap<usize, u8> = kept
        .iter()
        .zip(0_u8..)
        .map(|(&index, at)| (index, at))
        .collect();

    let mut edges = Edges::default();
    let on_top: HashSet<usize> = top.iter().copied().collect();
    for &index in kept.iter().filter(|&&index| Some(index) != hub) {
        let holder = if on_top.contains(&index) {
            hub
        } else {
            parent[index]
        };
        edges.add(holder, index, &place);
    }
    let tree = edges.pairs.len();
    for &(from, to) in lines {
        edges.add(Some(from), to, &place);
    }
    let names: Vec<(u32, &ConceptRow)> = holders
        .iter()
        .map(|index| (u32::from(place[index]), concepts[*index]))
        .collect();
    fitted(Picture {
        counts: counts(concepts),
        nodes: kept
            .iter()
            .map(|&index| kind_place(&concepts[index].kind))
            .collect(),
        edges: edges.pairs,
        tree,
        names,
        held: holders
            .iter()
            .map(|index| (u32::from(place[index]), sizes[*index]))
            .collect(),
    })
}

impl<'a> Drawable<'a> {
    fn of(folder: &'a FolderRows) -> Self {
        let mut concepts: Vec<&ConceptRow> = folder
            .concepts()
            .iter()
            .map(Arc::as_ref)
            .filter(|concept| is_drawn(concept))
            .collect();
        concepts.sort_by(|a, b| answer_format::utf16::compare(&a.source, &b.source));
        let by_id: HashMap<&str, usize> = concepts
            .iter()
            .enumerate()
            .map(|(at, concept)| (&*concept.id, at))
            .collect();
        let ends = |relation: &RelationRow| {
            let (from, to) = (by_id.get(&*relation.from)?, by_id.get(&*relation.to)?);
            (from != to).then_some((*from, *to))
        };

        let mut parent: Vec<Option<usize>> = vec![None; concepts.len()];
        let mut lines = Vec::new();
        for relation in contained(folder) {
            if let Some((holder, child)) = ends(relation) {
                parent[child] = Some(holder);
            }
        }
        for relation in folder.relations() {
            if let Some(rank) = line_rank(relation.relation_type)
                && let Some((from, to)) = ends(relation)
            {
                lines.push((from, rank, to));
            }
        }
        lines.sort_by_key(|&(from, rank, _)| (from, rank));

        let mut children = vec![Vec::new(); concepts.len()];
        for (index, holder) in parent.iter().enumerate() {
            if let Some(holder) = *holder {
                children[holder].push(index);
            }
        }
        Self {
            concepts,
            parent,
            children,
            lines: lines.into_iter().map(|(from, _, to)| (from, to)).collect(),
        }
    }

    /// The project holding the most; the first of two that hold as many.
    fn hub(&self) -> Option<usize> {
        let projects = (0..self.concepts.len())
            .rev()
            .filter(|&index| &*self.concepts[index].kind == "project");
        projects.max_by_key(|&index| self.children[index].len())
    }

    /// Everything nobody holds but the hub, domains first, so a cap keeps the domains and their
    /// names.
    fn top(&self, hub: Option<usize>) -> Vec<usize> {
        let mut top: Vec<usize> = (0..self.concepts.len())
            .filter(|&index| Some(index) != hub && self.parent[index].is_none())
            .collect();
        top.sort_by_key(|&index| match &*self.concepts[index].kind {
            "domain" => 0,
            "capability" => 1,
            "element" => 2,
            _ => 3,
        });
        top
    }
}

fn is_drawn(concept: &ConceptRow) -> bool {
    concept.has_own_document
        && MAP_KINDS.contains(&&*concept.kind)
        && !concept.source.starts_with("wiki/")
}

/// The relation that holds each concept, and no other container's list.
fn contained(folder: &FolderRows) -> impl Iterator<Item = &RelationRow> {
    folder
        .relations()
        .iter()
        .map(Arc::as_ref)
        .filter(|relation| relation_kind(relation) == RelationKind::Contains)
}

/// The order a concept's relations are drawn in. Being a kind of another is not drawn here.
const fn line_rank(relation: RelationType) -> Option<u8> {
    match relation {
        RelationType::DependsOn => Some(0),
        RelationType::RelatedTo => Some(1),
        RelationType::Describes => Some(2),
        RelationType::Contains => Some(3),
        RelationType::IsA => None,
    }
}

fn counts(concepts: &[&ConceptRow]) -> MapKindCounts {
    let mut counts = MapKindCounts::default();
    for concept in concepts {
        match &*concept.kind {
            "project" => counts.project += 1,
            "domain" => counts.domain += 1,
            "capability" => counts.capability += 1,
            _ => counts.element += 1,
        }
    }
    counts
}

fn kind_place(kind: &str) -> u8 {
    (0..)
        .zip(MAP_KINDS)
        .find_map(|(place, known)| (known == kind).then_some(place))
        .unwrap_or_default()
}

/// How many concepts each one holds through any number of steps, itself left out, following the
/// tree from `roots`. O(concepts).
fn subtree_sizes(roots: &[usize], children: &[Vec<usize>]) -> Vec<u32> {
    let mut order = roots.to_vec();
    let mut at = 0;
    while let Some(&index) = order.get(at) {
        order.extend(&children[index]);
        at += 1;
    }
    let mut sizes = vec![0; children.len()];
    for &index in order.iter().rev() {
        sizes[index] = children[index].iter().map(|&child| sizes[child] + 1).sum();
    }
    sizes
}

/// The domains of the first ring drawn as islands, in the ring's order.
fn biggest_domains(first_ring: &[usize], sizes: &[u32], concepts: &[&ConceptRow]) -> Vec<usize> {
    let mut domains: Vec<(usize, usize)> = first_ring
        .iter()
        .copied()
        .enumerate()
        .filter(|&(_, index)| &*concepts[index].kind == "domain")
        .collect();
    domains.sort_by_key(|&(at, index)| (std::cmp::Reverse(sizes[index]), at));
    domains.truncate(MAX_HOLDERS);
    domains.sort_unstable();
    domains.into_iter().map(|(_, index)| index).collect()
}

/// The concepts drawn: the hub, the holders, the rest of the first ring, then one concept from each
/// holder's tree in turn, so a cap leaves every island some members; what is left goes round the
/// rest of the first ring the same way. A holder is always kept before what it holds. O(concepts).
fn kept_concepts(
    hub: Option<usize>,
    holders: &[usize],
    first_ring: &[usize],
    children: &[Vec<usize>],
) -> Vec<usize> {
    let mut kept = Kept {
        is_kept: vec![false; children.len()],
        order: Vec::new(),
    };
    for &index in hub.iter().chain(holders).chain(first_ring) {
        kept.keep(index);
    }
    let is_holder: HashSet<usize> = holders.iter().copied().collect();
    let others: Vec<usize> = first_ring
        .iter()
        .copied()
        .filter(|index| !is_holder.contains(index))
        .collect();
    for roots in [holders, &others] {
        let mut queues: Vec<VecDeque<usize>> = roots
            .iter()
            .filter(|&&index| kept.is_kept[index] && !children[index].is_empty())
            .map(|&index| children[index].iter().copied().collect())
            .collect();
        while !queues.is_empty() && kept.order.len() < MAX_NODES {
            for queue in &mut queues {
                if let Some(index) = queue.pop_front()
                    && kept.keep(index)
                {
                    queue.extend(&children[index]);
                }
            }
            queues.retain(|queue| !queue.is_empty());
        }
    }
    kept.order
}

struct Kept {
    is_kept: Vec<bool>,
    order: Vec<usize>,
}

impl Kept {
    fn keep(&mut self, index: usize) -> bool {
        let is_new = !self.is_kept[index] && self.order.len() < MAX_NODES;
        if is_new {
            self.is_kept[index] = true;
            self.order.push(index);
        }
        is_new
    }
}

/// The lines drawn, each pair once whichever way it is said.
#[derive(Default)]
struct Edges {
    pairs: Vec<(u8, u8)>,
    seen: HashSet<(u8, u8)>,
}

impl Edges {
    fn add(&mut self, from: Option<usize>, to: usize, place: &HashMap<usize, u8>) {
        let ends = from.and_then(|from| Some((*place.get(&from)?, *place.get(&to)?)));
        if let Some((from, to)) = ends
            && self.pairs.len() < MAX_EDGES
            && self.seen.insert((from.min(to), from.max(to)))
        {
            self.pairs.push((from, to));
        }
    }
}

struct Picture<'a> {
    counts: MapKindCounts,
    nodes: Vec<u8>,
    edges: Vec<(u8, u8)>,
    tree: usize,
    names: Vec<(u32, &'a ConceptRow)>,
    held: Vec<(u32, u32)>,
}

/// The stored value inside `MAX_BYTES`: names shorten first, then relations go from the end, then
/// the names in other languages, then every name. The tree and the totals always stay.
fn fitted(picture: Picture<'_>) -> VaultMapSummary {
    let Picture {
        counts,
        nodes,
        edges,
        tree,
        names,
        held,
    } = picture;
    let labels = |most| {
        names
            .iter()
            .map(|&(place, concept)| (place, short_label(&concept.title, most)))
            .collect()
    };
    let localized = |most| localized_labels(&names, most);
    let packed = |lines: usize| base64(edges.iter().take(lines).flat_map(|&(from, to)| [from, to]));
    let mut summary = VaultMapSummary {
        format: FORMAT,
        counts,
        nodes: base64(nodes),
        edges: packed(edges.len()),
        tree: u32::try_from(tree).unwrap_or_default(),
        labels: labels(LABEL_CHARS),
        localized: localized(LABEL_CHARS),
        held,
    };
    for most in SHORTER_LABELS {
        if is_small_enough(&summary) {
            return summary;
        }
        summary.labels = labels(most);
        summary.localized = localized(most);
    }
    let mut lines = edges.len();
    while !is_small_enough(&summary) && lines > tree {
        lines = lines.saturating_sub(EDGES_DROPPED).max(tree);
        summary.edges = packed(lines);
    }
    if !is_small_enough(&summary) {
        summary.localized = BTreeMap::new();
    }
    if !is_small_enough(&summary) {
        summary.labels = Vec::new();
    }
    summary
}

fn localized_labels(
    names: &[(u32, &ConceptRow)],
    most: usize,
) -> BTreeMap<String, Vec<(u32, String)>> {
    let mut localized: BTreeMap<String, Vec<(u32, String)>> = BTreeMap::new();
    for &(place, concept) in names {
        let title = short_label(&concept.title, most);
        for (locale, name) in concept.display_locales.iter().flatten() {
            let name = short_label(name, most);
            if !name.is_empty() && name != title {
                localized
                    .entry(locale.clone())
                    .or_default()
                    .push((place, name));
            }
        }
    }
    localized
}

fn is_small_enough(summary: &VaultMapSummary) -> bool {
    answer_format::json::to_string(summary).is_ok_and(|json| json.len() <= MAX_BYTES)
}

fn base64(bytes: impl IntoIterator<Item = u8>) -> String {
    use base64::Engine;
    let bytes: Vec<u8> = bytes.into_iter().collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// A title as a name: without control and format characters, at most `most` characters, cut with an
/// ellipsis.
fn short_label(title: &str, most: usize) -> String {
    let categories = CodePointMapData::<GeneralCategory>::new();
    let shown: String = title
        .chars()
        .filter(|&character| {
            !matches!(
                categories.get(character),
                GeneralCategory::Control | GeneralCategory::Format
            )
        })
        .collect();
    let shown = trim(&shown);
    if shown.chars().count() <= most {
        return shown.to_string();
    }
    shown
        .chars()
        .take(most.saturating_sub(1))
        .chain(['\u{2026}'])
        .collect()
}
