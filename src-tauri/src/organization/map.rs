//! The organization map's one read (`docs/specs/2026-12-04-organization-map.md`): the folder's
//! graph from `organization_documents`, placed by `map_layout`'s clustered layout, with the
//! positions the screen already shows held where they are.

use std::collections::HashMap;

use map_layout::{layout_clustered_graph, ClusteredBody, ClusteredInput, ClusteredLink, Point};
use organization_documents::{
    organization_graph, read_folder, DocumentType, OrganizationGraph, OrganizationLink,
};
use serde::{Deserialize, Serialize};

use super::open;
use crate::open_vault::pool::{run_on, Pool};

/// The room a document keeps clear around its centre, in pixels: its mark's, which grows with the
/// square root of how many lines meet it, or half its title's width when that is wider, so the
/// titles of neighbours do not sit on each other.
const ROOM_BASE: f64 = 14.0;
const ROOM_PER_LINE: f64 = 3.0;
/// A title's width estimated at the map's label size: a character from U+1100 on (Hangul, kana,
/// CJK) is wide, every other narrow. Titles wider than the cap are cut short where drawn.
const NARROW_CHARACTER_PX: f64 = 6.2;
const WIDE_CHARACTER_PX: f64 = 11.0;
const TITLE_WIDTH_CAP_PX: f64 = 160.0;

/// A position the screen shows a document at, which the layout keeps.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub(crate) struct HeldPosition {
    slug: String,
    x: f64,
    y: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MapDocument {
    slug: String,
    kind: DocumentType,
    title: String,
    x: f64,
    y: f64,
    home: Option<String>,
    not_known: Vec<String>,
    past_due: bool,
    /// How many lines meet the document.
    degree: usize,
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

fn title_width(title: &str) -> f64 {
    title
        .chars()
        .map(|character| {
            if character >= '\u{1100}' {
                WIDE_CHARACTER_PX
            } else {
                NARROW_CHARACTER_PX
            }
        })
        .sum::<f64>()
        .min(TITLE_WIDTH_CAP_PX)
}

fn room_radius(title: &str, degree: usize) -> f64 {
    (ROOM_BASE + ROOM_PER_LINE * (degree as f64).sqrt()).max(title_width(title) / 2.0)
}

/// `graph` placed, keeping every `held` position whose slug is still a document.
fn place(graph: OrganizationGraph, held: &[HeldPosition]) -> OrganizationMap {
    let mut degree: HashMap<&str, usize> = HashMap::new();
    for link in &graph.links {
        *degree.entry(link.from.as_str()).or_default() += 1;
        *degree.entry(link.to.as_str()).or_default() += 1;
    }
    let degree_of = |slug: &str| degree.get(slug).copied().unwrap_or_default();
    let input = ClusteredInput {
        bodies: graph
            .nodes
            .iter()
            .map(|node| ClusteredBody {
                id: node.slug.clone(),
                home: node.home.clone(),
                radius: room_radius(&node.title, degree_of(&node.slug)),
            })
            .collect(),
        links: graph
            .links
            .iter()
            .map(|link| ClusteredLink {
                from: link.from.clone(),
                to: link.to.clone(),
            })
            .collect(),
        held: held
            .iter()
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
    let layout = layout_clustered_graph(&input);
    let at: HashMap<&str, Point> = layout
        .positions
        .iter()
        .map(|(slug, at)| (slug.as_str(), *at))
        .collect();
    let documents = graph
        .nodes
        .iter()
        .map(|node| {
            let position = at
                .get(node.slug.as_str())
                .copied()
                .unwrap_or(Point { x: 0.0, y: 0.0 });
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
            }
        })
        .collect();
    OrganizationMap {
        documents,
        extent: MapExtent {
            min_x: layout.extent.min_x,
            min_y: layout.extent.min_y,
            max_x: layout.extent.max_x,
            max_y: layout.extent.max_y,
        },
        links: graph.links,
    }
}

/// The organization map of the granted folder at `root_path` on `today`, keeping each `held`
/// position (a slug that is no longer a document is ignored). The folder is read on the read pool
/// and placed on the layout pool; only a folder that is not granted or cannot be opened fails the
/// call.
#[tauri::command]
pub(crate) async fn organization_map(
    root_path: String,
    today: String,
    held: Vec<HeldPosition>,
) -> Result<OrganizationMap, String> {
    let vault = open(&root_path)?;
    let graph = run_on(Pool::Read, move || {
        Ok(organization_graph(&read_folder(&vault), &today))
    })
    .await?;
    Ok(run_on(Pool::Layout, move || Ok(place(graph, &held))).await?)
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
    fn a_document_counts_every_line_that_meets_it_at_either_end() {
        let map = place(graph(), &[]);
        let degrees: Vec<(&str, usize)> = map
            .documents
            .iter()
            .map(|document| (document.slug.as_str(), document.degree))
            .collect();
        assert_eq!(degrees, [(LEAD, 2), (TEAM, 1), (WORK, 1)]);
    }

    #[test]
    fn a_document_keeps_room_for_its_mark_or_half_its_title_whichever_is_wider() {
        assert_eq!(room_radius("HR", 0), ROOM_BASE);
        assert_eq!(room_radius("HR", 4), ROOM_BASE + 2.0 * ROOM_PER_LINE);
        let eight_wide_three_narrow = (8.0 * WIDE_CHARACTER_PX + 3.0 * NARROW_CHARACTER_PX) / 2.0;
        assert!((room_radius("보상 청구 처리 업무", 0) - eight_wide_three_narrow).abs() < 1e-9);
        assert_eq!(room_radius(&"보".repeat(40), 0), TITLE_WIDTH_CAP_PX / 2.0);
    }

    #[test]
    fn a_held_document_stays_exactly_where_it_was_and_a_held_slug_that_is_gone_changes_nothing() {
        let kept = place(graph(), &[held(LEAD, 123.456_789, -98.7)]);
        let lead = &kept.documents[0];
        assert_eq!((lead.x, lead.y), (123.456_789, -98.7));
        let with_a_gone_slug = place(
            graph(),
            &[
                held(LEAD, 123.456_789, -98.7),
                held("organization/roles/gone", 0.0, 0.0),
            ],
        );
        assert_eq!(with_a_gone_slug, kept);
    }
}
