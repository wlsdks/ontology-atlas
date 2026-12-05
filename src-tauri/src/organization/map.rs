//! The organization map's one read (`docs/specs/2026-12-04-organization-map.md`): the folder's
//! graph from `organization_documents`, placed by `map_layout`'s clustered layout, with the
//! positions the screen already shows held where they are.

use std::collections::HashMap;

use map_layout::{
    layout_clustered_graph, ClusteredBody, ClusteredInput, ClusteredLayout, ClusteredLink, Point,
};
use name_match::{NameQuery, NodeNames};
use organization_documents::{
    organization_graph, read_folder, ways_between, DocumentType, OrganizationGraph,
    OrganizationLink, Ways,
};
use serde::{Deserialize, Serialize};

use super::open;
use crate::coded_error::coded;
use crate::open_vault::pool::{run_on, Pool};

/// An end of a way names no document of the folder (it was removed or renamed since the map read).
const WAY_UNKNOWN_END: &str = "organization-way-unknown-end";
/// The most rows Find lists.
const FIND_ROWS_MAX: usize = 8;

/// The room a document keeps clear around its centre, in pixels: its mark's, which grows with the
/// square root of how many lines meet it, or half its title's width when that is wider, so the
/// titles of neighbours do not sit on each other. The map draws the least mark's radius 14 and the
/// busiest's 28 (`--organization-map-node-radius`, one step per doubling of its lines); this room
/// is wider than that radius at every step, and of the rooms tried it left the most titles drawn
/// at the size the map opens at, on a 54-document folder at 1440 by 900.
const ROOM_BASE: f64 = 18.0;
const ROOM_PER_LINE: f64 = 4.0;
/// A title's width estimated at the map's label size: a character from U+1100 on (Hangul, kana,
/// CJK) is wide, every other narrow. Titles wider than the cap are cut short where drawn.
const NARROW_CHARACTER_PX: f64 = 6.2;
const WIDE_CHARACTER_PX: f64 = 11.0;
const TITLE_WIDTH_CAP_PX: f64 = 160.0;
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

/// `layout` when every coordinate in it is a finite number; otherwise an error, so the map never
/// sends a `null` coordinate.
fn finite(layout: ClusteredLayout) -> Result<ClusteredLayout, String> {
    let extent = [
        layout.extent.min_x,
        layout.extent.min_y,
        layout.extent.max_x,
        layout.extent.max_y,
    ];
    if layout
        .positions
        .iter()
        .flat_map(|(_, at)| [at.x, at.y])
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
    let layout = finite(layout_clustered_graph(&input))?;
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
    fn a_document_keeps_room_for_its_mark_or_half_its_title_whichever_is_wider() {
        assert_eq!(room_radius("HR", 0), ROOM_BASE);
        assert_eq!(room_radius("HR", 4), ROOM_BASE + 2.0 * ROOM_PER_LINE);
        let eight_wide_three_narrow = (8.0 * WIDE_CHARACTER_PX + 3.0 * NARROW_CHARACTER_PX) / 2.0;
        assert!((room_radius("보상 청구 처리 업무", 0) - eight_wide_three_narrow).abs() < 1e-9);
        assert_eq!(room_radius(&"보".repeat(40), 0), TITLE_WIDTH_CAP_PX / 2.0);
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
        let root = std::env::temp_dir().join(format!(
            "atlas-organization-map-empty-{}",
            std::process::id()
        ));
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
        let layout = |at: Point, max_x: f64| ClusteredLayout {
            positions: vec![(LEAD.to_string(), at)],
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
