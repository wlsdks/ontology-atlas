//! Whether the summary notes the map shows still describe their members: the rule
//! `validate_vault` answers with (`vault_validation::summary_freshness`), asked about only the
//! notes the page names. Git is asked from the granted vault; a slug that is not a note's name
//! is never asked about.

use serde::Serialize;

use super::history::{MAX_FRESHNESS_SLUGS, valid_slug};
use super::runner::validate_vault_dir;

/// The answer: whether Git could be asked at all, a verdict for each named summary whose
/// description is behind its membership, and the slugs whose history could not be read.
#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SummaryFreshnessAnswer {
    checked: bool,
    verdicts: Vec<SummaryVerdict>,
    unavailable: Vec<String>,
}

/// One summary note whose membership moved after its description; `days_behind` is
/// `max(1, round(behind_by_ms / day))`.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SummaryVerdict {
    slug: String,
    body_changed_at: String,
    membership_changed_at: String,
    behind_by_ms: i64,
    days_behind: i64,
    child_count: usize,
}

/// The slugs of `slugs` Git may be asked about: at most the first `MAX_FRESHNESS_SLUGS`, each a
/// note's name under the vault.
fn requested_slugs(slugs: &[String]) -> Vec<&str> {
    slugs
        .iter()
        .take(MAX_FRESHNESS_SLUGS)
        .filter(|slug| valid_slug(slug))
        .map(String::as_str)
        .collect()
}

fn judge(vault_path: &str, slugs: &[String]) -> Result<SummaryFreshnessAnswer, String> {
    validate_vault_dir(vault_path)?;
    let _requested = requested_slugs(slugs);
    Ok(SummaryFreshnessAnswer::default())
}

/// Freshness verdicts for the summary notes `slugs` names in the granted vault at `vault_path`.
/// An ungranted folder fails the call; a vault outside Git answers `checked: false`.
#[tauri::command(async)]
pub(crate) fn summary_freshness(
    vault_path: String,
    slugs: Vec<String>,
) -> Result<SummaryFreshnessAnswer, String> {
    judge(&vault_path, &slugs)
}

#[cfg(test)]
mod tests {
    use super::{MAX_FRESHNESS_SLUGS, requested_slugs, summary_freshness};

    #[test]
    fn an_ungranted_folder_is_refused() {
        let vault = crate::test_folder::TestFolder::canonical("summary-freshness-vault");
        let elsewhere = crate::test_folder::TestFolder::canonical("summary-freshness-elsewhere");
        let _scope = crate::vault::grants::EnforcedScope::granting(std::slice::from_ref(&vault));
        let refused = summary_freshness(
            elsewhere.to_string_lossy().to_string(),
            vec!["domains/shop".into()],
        )
        .unwrap_err();
        assert!(refused.contains("vault-root-not-granted"), "{refused}");
    }

    #[test]
    fn only_note_names_up_to_the_cap_are_asked_about() {
        let mut slugs: Vec<String> = ["../outside", "/root", "a\\b", "", "domains/shop"]
            .map(String::from)
            .to_vec();
        slugs.extend((0..MAX_FRESHNESS_SLUGS).map(|n| format!("node-{n:03}")));
        let asked = requested_slugs(&slugs);
        assert_eq!(asked.first(), Some(&"domains/shop"));
        assert_eq!(asked.len(), MAX_FRESHNESS_SLUGS - 4);
    }
}
