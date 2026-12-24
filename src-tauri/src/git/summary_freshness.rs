//! Whether the summary notes the map shows still describe their members: the rule
//! `validate_vault` answers with (`vault_validation::summary_freshness`), asked about only the
//! notes the page names. Git is asked from the granted vault; a slug that is not a note's name
//! is never asked about.
//!
//! The rule reads each named note from the disk (its kind and members) and the history of its
//! file from Git (when its body and its members last changed). One call reads what the page used
//! to read in one call per note and one more per revision.
//!
//! A read stops before its next note once `vault_validation::HISTORY_READ_BUDGET` has passed,
//! and the notes not reached are unavailable. Each call carries a request number; one that a
//! newer number for the same folder replaced stops there too and answers `cancelled`.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, PoisonError};

use serde::Serialize;
use source_scan::place_folder;
use vault_document::{LoadedDocument, LoadedVault};
use vault_validation::{KeptHistory, StaleSummary, budget_spent};

use super::history::{MAX_FRESHNESS_SLUGS, valid_slug};
use super::repo::find_repo_root;
use super::runner::hardened_repository;
use crate::coded_error::coded;
use crate::vault::GrantedVault;

#[cfg(test)]
mod tests;

/// The kinds whose body summarises their members, as the rule filters them: a slug of another
/// kind is not asked about. Were the two lists to differ, the rule would read its own list again
/// and judge it alike, so a verdict never depends on this copy.
const SUMMARY_KINDS: [&str; 2] = ["project", "domain"];
const DAY_MS: i64 = 86_400_000;

/// What Git said about the summaries' histories, kept for the app's life while the history is
/// unchanged: at most four answers across every folder and 16 MiB together, the oldest dropped
/// first.
static KEPT: LazyLock<KeptHistory> = LazyLock::new(KeptHistory::default);

/// The newest request number each vault folder was asked with: one number per folder the app
/// asked about in its life.
static NEWEST_REQUESTS: LazyLock<NewestRequests> = LazyLock::new(NewestRequests::default);

#[derive(Default)]
struct NewestRequests(Mutex<HashMap<PathBuf, u64>>);

impl NewestRequests {
    /// Takes `request` as the newest for `vault`, unless a newer one came first; whether it did.
    fn begin(&self, vault: &Path, request: u64) -> bool {
        let mut newest = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let held = newest.entry(vault.to_path_buf()).or_insert(request);
        if request < *held {
            return false;
        }
        *held = request;
        true
    }

    /// Whether no newer request came for `vault` since `request` began.
    fn is_newest(&self, vault: &Path, request: u64) -> bool {
        let newest = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        newest.get(vault) == Some(&request)
    }
}

/// The answer: whether Git could be asked at all, a verdict for each named summary whose
/// description is behind its membership, the slugs whose history could not be read, and those whose
/// history is cut short, as in a shallow clone, before it says which of the two moved last.
#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SummaryFreshnessAnswer {
    checked: bool,
    verdicts: Vec<SummaryVerdict>,
    unavailable: Vec<String>,
    cut_short: Vec<String>,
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

/// The verdict a row gives, or the slug of a summary its history says too little of.
fn verdict_of(row: StaleSummary) -> Result<SummaryVerdict, String> {
    match row {
        StaleSummary::Behind {
            slug,
            child_count,
            body_changed_at,
            membership_changed_at,
            behind_by_ms,
            ..
        } => Ok(SummaryVerdict {
            slug,
            body_changed_at,
            membership_changed_at,
            behind_by_ms,
            days_behind: days_behind(behind_by_ms),
            child_count,
        }),
        StaleSummary::ShortHistory { slug, .. } => Err(slug),
    }
}

fn is_summary(document: &LoadedDocument) -> bool {
    document
        .frontmatter()
        .text("kind")
        .is_some_and(|kind| SUMMARY_KINDS.contains(&kind))
}

/// The answer for `slugs` in the granted vault `vault_dir`, or `cancelled` once `superseded` says
/// a newer request replaced this one.
fn judge(
    vault_dir: &GrantedVault,
    slugs: &[String],
    superseded: &dyn Fn() -> bool,
) -> Result<SummaryFreshnessAnswer, String> {
    let requested = requested_slugs(slugs);
    let Some(repo_root) = find_repo_root(vault_dir)? else {
        return Ok(SummaryFreshnessAnswer::default());
    };
    // A folder Git cannot name is not checked: the repository's top would be another place.
    let Ok(placed) = place_folder(&repo_root, vault_dir) else {
        return Ok(SummaryFreshnessAnswer::default());
    };
    let root = vault_dir.open().map_err(|error| error.to_string())?;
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
            unavailable,
            ..SummaryFreshnessAnswer::default()
        });
    }
    let repository = hardened_repository(&repo_root);
    let scope = placed.path;
    let summaries: Vec<&str> = documents.iter().map(LoadedDocument::slug).collect();
    let spent = budget_spent();
    let stop = || superseded() || spent();
    let revisions = KEPT.node_revisions(&repository, &scope, &summaries, &stop);
    if superseded() {
        return Err(coded("cancelled", ""));
    }
    unavailable.extend(revisions.unread_slugs.iter().cloned());
    let this_read = KeptHistory::answering(&repository, &scope, &summaries, Arc::clone(&revisions));
    let freshness =
        vault_validation::summary_freshness(&documents, Ok((&repository, &scope)), &this_read);
    let mut verdicts = Vec::new();
    let mut cut_short = Vec::new();
    for row in freshness.stale {
        match verdict_of(row) {
            Ok(verdict) => verdicts.push(verdict),
            Err(slug) => cut_short.push(slug),
        }
    }
    Ok(SummaryFreshnessAnswer {
        checked: freshness.checked,
        verdicts,
        unavailable,
        cut_short,
    })
}

/// Freshness verdicts for the summary notes `slugs` names in the granted vault at `vault_path`.
/// An ungranted folder fails the call; a vault outside Git, or one Git cannot name (a line break or
/// a name that is not text), answers `checked: false`; a call whose
/// `request` is older than the newest for its folder, then or before its next note, fails with
/// `cancelled`.
#[tauri::command(async)]
pub(crate) fn summary_freshness(
    vault_path: String,
    slugs: Vec<String>,
    request: u64,
) -> Result<SummaryFreshnessAnswer, String> {
    crate::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        if !NEWEST_REQUESTS.begin(&vault_dir, request) {
            return Err(coded("cancelled", ""));
        }
        judge(&vault_dir, &slugs, &|| {
            !NEWEST_REQUESTS.is_newest(&vault_dir, request)
        })
    })
}
