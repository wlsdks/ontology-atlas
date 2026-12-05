//! The Measures screen's one read (`docs/specs/2026-12-05-organization-measures.md`): each goal's
//! measures, their readings, verdict and cautions on `today`, from `organization_documents`.

use organization_documents::{is_date, read_folder, OrganizationMeasures};

use super::open;
use crate::coded_error::coded;
use crate::open_vault::pool::{run_on, Pool};

/// `today` is not a calendar day written `YYYY-MM-DD`, so no verdict can be dated against it.
const BAD_TODAY: &str = "organization-bad-today";

/// `today` as a day the verdicts are judged on, or the coded refusal; the flow reads on a day too.
pub(super) fn checked_today(today: &str) -> Result<(), String> {
    if is_date(today) {
        Ok(())
    } else {
        Err(coded(BAD_TODAY, today))
    }
}

/// The measures of the granted folder at `root_path` on `today` (`YYYY-MM-DD`). A document that
/// cannot be read is left out; only a `today` that is not a date or a folder that is not granted
/// or cannot be opened fails the call.
#[tauri::command]
pub(crate) async fn organization_measures(
    root_path: String,
    today: String,
) -> Result<OrganizationMeasures, String> {
    checked_today(&today)?;
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(organization_documents::organization_measures(
            &read_folder(&vault),
            &today,
        ))
    })
    .await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn today_is_a_calendar_day_or_the_call_is_refused_with_its_code() {
        assert_eq!(checked_today("2026-12-05"), Ok(()));
        for wrong in ["2026-02-30", "today", "", "2026-12-05T00:00"] {
            let refused = checked_today(wrong).unwrap_err();
            assert!(refused.starts_with(BAD_TODAY), "{wrong:?}: {refused}");
        }
    }
}
