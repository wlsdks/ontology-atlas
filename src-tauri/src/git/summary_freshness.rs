//! Whether the summary notes the map shows still describe their members: the rule
//! `validate_vault` answers with (`vault_validation::summary_freshness`), asked about only the
//! notes the page names. Git is asked from the granted vault; a slug that is not a note's name
//! is never asked about.
//!
//! The rule reads each named note from the disk (its kind and members) and the history of its
//! file from Git (when its body and its members last changed). One call reads what the page used
//! to read in one call per note and one more per revision.

use std::sync::{Arc, LazyLock};

use confined_files::VaultRoot;
use serde::Serialize;
use vault_document::{LoadedDocument, LoadedVault};
use vault_validation::{KeptHistory, StaleSummary};

use super::history::{MAX_FRESHNESS_SLUGS, valid_slug};
use super::repo::{find_repo_root, vault_place};
use super::runner::{hardened_repository, validate_vault_dir};

#[cfg(test)]
mod tests;

/// The kinds whose body summarises their members, as the rule filters them: a slug of another
/// kind is not asked about. Were the two lists to differ, the rule would read its own list again
/// and judge it alike, so a verdict never depends on this copy.
const SUMMARY_KINDS: [&str; 2] = ["project", "domain"];
const DAY_MS: i64 = 86_400_000;

/// What Git said about the summaries' histories, kept for the app's life while the history is
/// unchanged: at most four answers across every folder, each of at most `MAX_FRESHNESS_SLUGS`
/// notes and their newest 40 revisions, the oldest dropped first.
static KEPT: LazyLock<KeptHistory> = LazyLock::new(KeptHistory::default);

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
/// note's name under the vault, each once.
fn requested_slugs(slugs: &[String]) -> Vec<&str> {
    let mut asked: Vec<&str> = Vec::new();
    for slug in slugs.iter().take(MAX_FRESHNESS_SLUGS) {
        if valid_slug(slug) && !asked.contains(&slug.as_str()) {
            asked.push(slug);
        }
    }
    asked
}

/// A lag in whole days, rounded half up and never below one, so a real lag never reads as zero.
fn days_behind(behind_by_ms: i64) -> i64 {
    ((behind_by_ms + DAY_MS / 2).div_euclid(DAY_MS)).max(1)
}

fn verdict_of(row: StaleSummary) -> Option<SummaryVerdict> {
    match row {
        StaleSummary::Behind {
            slug,
            child_count,
            body_changed_at,
            membership_changed_at,
            behind_by_ms,
            ..
        } => Some(SummaryVerdict {
            slug,
            body_changed_at,
            membership_changed_at,
            behind_by_ms,
            days_behind: days_behind(behind_by_ms),
            child_count,
        }),
        // A history too short to tell which clock moved last is not drawn on the map.
        StaleSummary::ShortHistory { .. } => None,
    }
}

fn is_summary(document: &LoadedDocument) -> bool {
    document
        .frontmatter()
        .text("kind")
        .is_some_and(|kind| SUMMARY_KINDS.contains(&kind))
}

fn judge(vault_path: &str, slugs: &[String]) -> Result<SummaryFreshnessAnswer, String> {
    let vault_dir = validate_vault_dir(vault_path)?;
    let requested = requested_slugs(slugs);
    let Some(repo_root) = find_repo_root(&vault_dir)? else {
        return Ok(SummaryFreshnessAnswer::default());
    };
    let root = VaultRoot::open(&vault_dir).map_err(|error| error.to_string())?;
    let mut unavailable = Vec::new();
    let mut documents = Vec::new();
    for slug in requested {
        match LoadedVault::read_named(&root, slug) {
            Ok(Some(document)) if is_summary(&document) => documents.push(document),
            Ok(_) => {}
            Err(_) => unavailable.push(slug.to_string()),
        }
    }
    if documents.is_empty() {
        return Ok(SummaryFreshnessAnswer {
            checked: true,
            verdicts: Vec::new(),
            unavailable,
        });
    }
    let repository = hardened_repository(&repo_root);
    let scope = vault_place(&repo_root, &vault_dir);
    let summaries: Vec<&str> = documents.iter().map(LoadedDocument::slug).collect();
    let revisions = KEPT.node_revisions(&repository, &scope, &summaries);
    unavailable.extend(revisions.unread_slugs.iter().cloned());
    let this_read = KeptHistory::answering(&repository, &scope, &summaries, Arc::clone(&revisions));
    let freshness =
        vault_validation::summary_freshness(&documents, Ok((&repository, &scope)), &this_read);
    Ok(SummaryFreshnessAnswer {
        checked: freshness.checked,
        verdicts: freshness.stale.into_iter().filter_map(verdict_of).collect(),
        unavailable,
    })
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
