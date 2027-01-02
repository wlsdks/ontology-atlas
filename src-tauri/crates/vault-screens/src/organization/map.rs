//! The organization map's commands (`docs/specs/2026-12-04-organization-map.md`): the folder is
//! read here on the read pool, and `organization_documents::organization_map` places it (laid out
//! by unit, held positions kept, each unit's caption) and answers Find, so those rules are tested
//! with the crate on every OS.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use organization_documents::organization_map::{
    FindCandidate, FoundDocument, HeldPosition, OrganizationMap, find_documents, place,
};
use organization_documents::{
    Ways, organization_graph, read_folder, ways_apart_from_chart, ways_between,
};

use super::{day_of, open};
use crate::open_vault::{Pool, run_on};
use atlas_contract::coded_error::coded;

/// An end of a way names no document of the folder (it was removed or renamed since the map read).
const WAY_UNKNOWN_END: &str = "organization-way-unknown-end";

/// The organization map of the granted folder at `root_path` on `today`, keeping each `held`
/// position (a slug that is no longer a document is ignored). The folder is read and placed on the
/// read pool; only a folder that is not granted or cannot be opened, or a layout that gives a
/// coordinate that is not a finite number, fails the call.
#[tauri::command]
pub async fn organization_map(
    root_path: String,
    today: String,
    held: Vec<HeldPosition>,
) -> Result<OrganizationMap, String> {
    let today = day_of(&today)?;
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
/// document of the folder is refused with its slug. `apart_from_chart`: a way that does not run along
/// the organization chart comes first, as the sheet of a large organization asks.
#[tauri::command]
pub async fn organization_map_ways(
    root_path: String,
    today: String,
    from: String,
    to: String,
    apart_from_chart: bool,
) -> Result<Ways, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    run_on(Pool::Read, move || {
        let graph = organization_graph(&read_folder(&vault), &today);
        let ways = if apart_from_chart {
            ways_apart_from_chart(&graph, &from, &to)
        } else {
            ways_between(&graph, &from, &to)
        };
        Ok(ways.map_err(|unknown| coded(WAY_UNKNOWN_END, unknown.0)))
    })
    .await?
}

/// Find on the organization map: the map's `documents` whose title matches `query`, best first.
/// Pure: no file is read, so it answers within a keystroke on the main thread.
#[tauri::command]
pub fn organization_map_find(query: String, documents: Vec<FindCandidate>) -> Vec<FoundDocument> {
    find_documents(&query, &documents)
}
