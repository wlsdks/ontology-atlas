//! The count of the checked-out working tree (`git ls-files -co --exclude-standard`), each file
//! classified and attributed, and the weeks from [`super::history`].
//!
//! A file is read once per version: what the classifier found in a path's text is kept in
//! [`CountCache`] while the app runs, keyed by the text, so a recount and each week read again only
//! what changed. The count reads files and Git and sends nothing anywhere.

pub(super) mod classified;
mod concepts;
pub(super) mod git;
pub(super) mod kept_weeks;
#[cfg(test)]
mod tests;

use std::path::{Path, PathBuf};

use confined_files::{
    DiskSource, ScanRoots, SourceFiles, SourceReadError, VaultRoot, VaultRootError, now_nanoseconds,
};
use tauri::{AppHandle, Manager};
use workaround_count::attribute::{self, Attribution};
use workaround_count::{
    ReportStatus, WorkaroundFinding, WorkaroundPlace, WorkaroundProgress, WorkaroundReport,
};

pub(super) use classified::Classify;
pub use classified::CountCache;
pub(crate) use concepts::Concepts;
use kept_weeks::{KeptWeeks, PerFile};

/// A file larger than this is left out as unreadable: a generated bundle, not code a person wrote.
pub(super) const MAX_FILE_BYTES: usize = 1024 * 1024;
/// How much text is held at once: a repository's source is tens of megabytes, and what a count holds
/// at its height the app keeps from the system for long after.
pub(super) const BATCH_BYTES: usize = 8 * 1024 * 1024;

/// What one version of the source holds: the findings in path and line order, how many files were
/// classified and how many were left out.
#[derive(Debug, Default)]
pub(super) struct Counted {
    pub(super) findings: Vec<WorkaroundFinding>,
    pub(super) files: u32,
    pub(super) unreadable: u32,
    /// How many of the unreadable another count may find: not in this clone, or not given by Git.
    pub(super) missing: u32,
}

impl Counted {
    /// Each file's count, for the week strip.
    pub(super) fn per_file(&self) -> PerFile {
        let mut files = PerFile::new();
        for finding in &self.findings {
            *files.entry(finding.file.clone()).or_insert(0) += 1;
        }
        files
    }
}

/// Whether the count reads this repository-relative path: TypeScript or JavaScript, and no part of
/// it hidden (`.github/`, `.storybook/`), as a vault read skips dotfiles.
pub(super) fn is_counted(path: &str) -> bool {
    workaround_count::classify::is_counted_file(path)
        && !path.split('/').any(|part| part.starts_with('.'))
}

/// The workarounds of a file a person or an agent wrote; a generated file holds none to fix.
pub(super) fn in_written_code(path: &str, text: &str) -> Vec<WorkaroundFinding> {
    if repository_survey::is_generated(path, text) {
        return Vec::new();
    }
    workaround_count::classify::classify_file(path, text)
}

/// Counts the repository that holds `vault_root`, sending the working tree's count and then each
/// week on `progress`.
pub(crate) fn read(
    app: &AppHandle,
    vault_root: &str,
    progress: &dyn Fn(WorkaroundProgress),
) -> Result<WorkaroundReport, String> {
    let (vault_dir, repo_root) = git_calls::repo::vault_and_repository(vault_root)?;
    let cache = app.state::<CountCache>();
    let classify: &Classify = &in_written_code;
    let Some(repo_root) = repo_root else {
        let report = empty_report(ReportStatus::NoRepository, String::new());
        progress(WorkaroundProgress::Now {
            report: report.clone(),
        });
        return Ok(report);
    };
    let concepts = concepts_of(vault_dir.open())?;
    let today = super::history::today(&repo_root);
    let listed = Path::new(vault_root);
    let kept = app.path().app_cache_dir();
    let kept = kept.map_or_else(
        |_| KeptWeeks::default(),
        |at| KeptWeeks::of_folder(&at, listed),
    );
    count_repository(
        &repo_root,
        &Attribution::new(&concepts.paths),
        &cache,
        kept,
        classify,
        today,
        progress,
    )
}

pub(super) fn concepts_of(vault: Result<VaultRoot, VaultRootError>) -> Result<Concepts, String> {
    let vault =
        vault.map_err(|error| atlas_contract::coded_error::coded("vault-unreadable", error))?;
    concepts::concepts_of(&vault)
}

/// One place's workarounds of one shape, as a commit holds them.
pub(super) struct PlaceCount {
    /// As the person sees the place: the concept's title, or the folder.
    pub(super) name: String,
    pub(super) folder: String,
    pub(super) findings: Vec<WorkaroundFinding>,
}

/// `None` where `commit` holds none there, as when only changes that are not committed do.
pub(super) fn place_in_commit(
    repo_root: &Path,
    commit: &str,
    concepts: &Concepts,
    cache: &CountCache,
    place_id: &str,
    shape: &str,
) -> Result<Option<PlaceCount>, String> {
    let classify: &Classify = &in_written_code;
    let attribution = Attribution::new(&concepts.paths);
    let mut findings = super::history::count_commit(repo_root, commit, cache, classify)?.findings;
    findings.retain(|finding| {
        finding.shape == shape && attribution.owner(&finding.file).place_id() == place_id
    });
    let place = attribute::places(&findings, &attribution).pop();
    Ok(place.map(|place| {
        let folder = match place.folder.as_str() {
            "" => ".".to_string(),
            folder => folder.to_string(),
        };
        let name = place.concept_id.as_deref();
        PlaceCount {
            name: name.map_or_else(|| folder.clone(), |id| concepts.title_of(id).to_string()),
            folder,
            findings,
        }
    }))
}

/// The listed folder `root` was taken off the list.
pub fn forget(app: &AppHandle, root: &Path) {
    if let Ok(cache) = app.path().app_cache_dir() {
        kept_weeks::forget(&cache, root);
    }
}

/// The report of the repository at `repo_root`: the working tree first, sent on `progress`, then
/// each week, the weeks ending on or before `today`'s week.
pub(super) fn count_repository(
    repo_root: &Path,
    attribution: &Attribution,
    cache: &CountCache,
    kept: KeptWeeks,
    classify: &Classify,
    today: time::Date,
    progress: &dyn Fn(WorkaroundProgress),
) -> Result<WorkaroundReport, String> {
    let head = git::head(repo_root)?.unwrap_or_default();
    let now = working_tree(repo_root, cache, classify)?;
    let Some(now) = now else {
        let report = empty_report(ReportStatus::NoLanguage, head);
        progress(WorkaroundProgress::Now {
            report: report.clone(),
        });
        return Ok(report);
    };
    let mut places = attribute::places(&now.findings, attribution);
    name_fix_branches(&mut places);
    let off_map_total = places
        .iter()
        .filter(|place| place.concept_id.is_none())
        .map(|place| place.count)
        .sum();
    let mut report = WorkaroundReport {
        status: ReportStatus::Ready,
        total: u32::try_from(now.findings.len()).unwrap_or(u32::MAX),
        files_counted: now.files,
        unreadable: now.unreadable,
        off_map_total,
        places: workaround_count::rank::rank(places),
        weeks: Vec::new(),
        history_start: None,
        head: head.clone(),
    };
    progress(WorkaroundProgress::Now {
        report: report.clone(),
    });
    if head.is_empty() {
        return Ok(report);
    }
    let history = super::history::weeks(
        repo_root,
        attribution,
        cache,
        kept,
        classify,
        today,
        progress,
    )?;
    if let Some(eight_weeks_ago) = &history.eight_weeks_ago {
        for place in &mut report.places {
            place.count_eight_weeks_ago =
                Some(eight_weeks_ago.get(&place.id).copied().unwrap_or(0));
        }
    }
    report.weeks = history.weeks;
    report.history_start = history.history_start;
    Ok(report)
}

/// Each shape row names the branch a fix there starts on, by the rule the fix start uses.
pub(super) fn name_fix_branches(places: &mut [WorkaroundPlace]) {
    for place in places {
        for row in &mut place.shapes {
            row.fix_branch =
                super::fix_worktree::fix_branch(&row.shape, &place.id).unwrap_or_default();
        }
    }
}

fn empty_report(status: ReportStatus, head: String) -> WorkaroundReport {
    WorkaroundReport {
        status,
        total: 0,
        files_counted: 0,
        unreadable: 0,
        off_map_total: 0,
        places: Vec::new(),
        weeks: Vec::new(),
        history_start: None,
        head,
    }
}

/// The checked-out files as they are on the disk, tracked or new and not ignored; `None` when none
/// is TypeScript or JavaScript. A tracked file deleted from the disk is not counted; one that is
/// there and cannot be read, or is larger than [`MAX_FILE_BYTES`], is unreadable.
fn working_tree(
    repo_root: &Path,
    cache: &CountCache,
    classify: &Classify,
) -> Result<Option<Counted>, String> {
    let listed = git::working_tree_files(repo_root)?;
    let paths: Vec<String> = listed.into_iter().filter(|path| is_counted(path)).collect();
    if paths.is_empty() {
        return Ok(None);
    }
    let disk = source_disk(repo_root)?;
    let mut unreadable = 0u32;
    let mut files = 0u32;
    let mut findings: Vec<WorkaroundFinding> = Vec::new();
    let mut paths = paths.into_iter().peekable();
    while paths.peek().is_some() {
        let mut texts = Vec::new();
        let mut bytes = 0;
        for path in paths.by_ref() {
            let name = Path::new(&path);
            let kept = disk
                .stamp(name)
                .and_then(|now| cache.findings_on_disk(repo_root, &path, now));
            if let Some(found) = kept {
                files = files.saturating_add(1);
                findings.extend(found.iter().cloned());
                continue;
            }
            let read_at = now_nanoseconds();
            match disk.read_stamped_text(name) {
                Ok((text, stamp)) => {
                    bytes += text.len();
                    if let Some(stamp) = stamp.filter(|stamp| stamp.is_settled_at(read_at)) {
                        cache.read_on_disk(repo_root.join(name), stamp, &text);
                    }
                    texts.push((path, text.into_owned()));
                }
                Err(SourceReadError::Absent) => {}
                Err(SourceReadError::Refused(_)) => unreadable += 1,
            }
            if bytes >= BATCH_BYTES {
                break;
            }
        }
        files = files.saturating_add(u32::try_from(texts.len()).unwrap_or(u32::MAX));
        for (_, found) in cache.findings_of_texts(texts, classify) {
            findings.extend(found.iter().cloned());
        }
    }
    sort_findings(&mut findings);
    Ok(Some(Counted {
        findings,
        files,
        unreadable,
        missing: 0,
    }))
}

/// The disk below the repository's top, read only inside it and never through a hidden name.
pub(super) fn source_disk(repo_root: &Path) -> Result<DiskSource, String> {
    let root: PathBuf = repo_root.to_path_buf();
    let source_root = ScanRoots::new(root.clone(), root.clone())
        .map_err(|error| atlas_contract::coded_error::coded("repository-unreadable", error))?
        .allow(&root, "repository")
        .map_err(|error| atlas_contract::coded_error::coded("repository-unreadable", error))?;
    Ok(DiskSource::new(&source_root, MAX_FILE_BYTES))
}

/// Path, then line.
pub(super) fn sort_findings(findings: &mut [WorkaroundFinding]) {
    findings.sort_by(|one, other| (&one.file, one.line).cmp(&(&other.file, other.line)));
}
