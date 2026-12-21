//! The Measures screen's one read (`docs/specs/2026-12-05-organization-measures.md`): each goal's
//! measures, their readings, verdict and cautions on `today`, from `organization_documents`.

use organization_documents::{OrganizationMeasures, read_folder};

use super::{day_of, open};
use crate::open_vault::pool::{Pool, run_on};

/// The measures of the granted folder at `root_path` on `today` (`YYYY-MM-DD`). A document that
/// cannot be read is left out; only a `today` that is not a date or a folder that is not granted
/// or cannot be opened fails the call.
#[tauri::command]
pub(crate) async fn organization_measures(
    root_path: String,
    today: String,
) -> Result<OrganizationMeasures, String> {
    let today = day_of(&today)?;
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(organization_documents::organization_measures(
            &read_folder(&vault),
            &today,
        ))
    })
    .await?)
}
