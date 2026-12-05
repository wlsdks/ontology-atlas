//! The Flow tab's one read (`docs/specs/2026-12-05-organization-flow.md`): every process's steps in
//! order, its arrows, gates and what hangs on it on `today`, from `organization_documents`.

use organization_documents::{read_folder, OrganizationFlow};

use super::measures::checked_today;
use super::open;
use crate::open_vault::pool::{run_on, Pool};

/// The flows of the granted folder at `root_path` on `today` (`YYYY-MM-DD`). A document that cannot
/// be read is left out; only a `today` that is not a date or a folder that is not granted or cannot
/// be opened fails the call.
#[tauri::command]
pub(crate) async fn organization_flow(
    root_path: String,
    today: String,
) -> Result<OrganizationFlow, String> {
    checked_today(&today)?;
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(organization_documents::organization_flow(
            &read_folder(&vault),
            &today,
        ))
    })
    .await?)
}
