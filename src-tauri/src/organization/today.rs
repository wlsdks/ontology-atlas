//! Today's one read and how sure each answer is (`docs/specs/2026-12-05-organization-today.md`):
//! the risks, promises, what arrived since the last look, questions to ask, drafts waiting and
//! sources not yet read, and every standing answer's step, from `organization_documents`.

use organization_documents::{is_date, read_folder, OrganizationCertainty, OrganizationToday};

use super::measures::checked_today;
use super::open;
use crate::coded_error::coded;
use crate::open_vault::pool::{run_on, Pool};

/// The day the person last looked is not a calendar day written `YYYY-MM-DD`.
const BAD_SINCE: &str = "organization-bad-since";

/// `since` as a day new answers are counted from, or the coded refusal.
fn checked_since(since: Option<&str>) -> Result<(), String> {
    match since {
        Some(day) if !is_date(day) => Err(coded(BAD_SINCE, day)),
        _ => Ok(()),
    }
}

/// Today for the granted folder at `root_path` on `today` (`YYYY-MM-DD`), for a person who last
/// looked on `since` (`None` on the first open) and sits in the role `seat` (`None` when they
/// have not said; a slug that names no role of the folder is no seat). A document that cannot be
/// read is left out; only a `today` or `since` that is not a date, or a folder that is not
/// granted or cannot be opened, fails the call.
#[tauri::command]
pub(crate) async fn organization_today(
    root_path: String,
    today: String,
    since: Option<String>,
    seat: Option<String>,
) -> Result<OrganizationToday, String> {
    checked_today(&today)?;
    checked_since(since.as_deref())?;
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(organization_documents::organization_today(
            &read_folder(&vault),
            &today,
            since.as_deref(),
            seat.as_deref(),
        ))
    })
    .await?)
}

/// How sure every standing answer of the granted folder at `root_path` is on `today`
/// (`YYYY-MM-DD`): what the Map's panel and Organization's detail mark without reading Today.
#[tauri::command]
pub(crate) async fn organization_certainty(
    root_path: String,
    today: String,
) -> Result<OrganizationCertainty, String> {
    checked_today(&today)?;
    let vault = open(&root_path)?;
    Ok(run_on(Pool::Read, move || {
        Ok(organization_documents::organization_certainty(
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
    fn since_is_absent_or_a_calendar_day_or_the_call_is_refused_with_its_code() {
        assert_eq!(checked_since(None), Ok(()));
        assert_eq!(checked_since(Some("2026-12-01")), Ok(()));
        for wrong in ["2026-02-30", "yesterday", "", "2026-12-01T00:00"] {
            let refused = checked_since(Some(wrong)).unwrap_err();
            assert!(refused.starts_with(BAD_SINCE), "{wrong:?}: {refused}");
        }
    }
}
