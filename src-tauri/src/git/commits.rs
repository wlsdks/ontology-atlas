#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;

use super::briefing::valid_hash;
use super::changes::{
    ChangeEntry, FolderChanges, KindSlug, SnapshotCounts, build_change_summary, count_by_status,
    format_snapshot_summary, get_folder_changes, path_based_slug, read_kind_slug,
};
use super::document::vault_document_path;
use super::repo::{require_repo_root, vault_pathspec};
use super::runner::{run_git, validate_vault_dir};

#[cfg(test)]
mod tests;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitInfo {
    short_hash: String,
    hash: String,
    subject: String,
    relative_time: String,
    iso_time: String,
    /// Carries `kind`/`slug` so history reads at the concept level. A merge's are what it brought
    /// onto the first-parent line, the change `git_commit_diff` shows.
    files: Vec<ChangeEntry>,
    /// More than one parent: a row whose files name no concept reads "brought in".
    is_merge: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDiffResult {
    count: usize,
    files: Vec<ChangeEntry>,
    /// New files appear only in the list.
    diff: String,
    too_large: bool,
    /// The subject `git_snapshot` would write for `files`, so the panel predicts it from Rust.
    summary: String,
    /// `files` by status, from the same entries as the list and the summary.
    counts: SnapshotCounts,
}

/// One commit's vault-scope patch. The commit's files come with its `git_history` row, so this
/// carries no list, subject or counts of its own.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitDiffResult {
    diff: String,
    too_large: bool,
}

/// The largest of this repository's 1,500 vault commits is 565 KB.
const MAX_TREE_DIFF_BYTES: usize = 2 * 1024 * 1024;

/// `diff`, or nothing when it is past [`MAX_TREE_DIFF_BYTES`], and whether it was.
fn capped_diff(diff: String) -> (String, bool) {
    let too_large = diff.len() > MAX_TREE_DIFF_BYTES;
    (if too_large { String::new() } else { diff }, too_large)
}

fn diff_result(files: Vec<ChangeEntry>, diff: String) -> GitDiffResult {
    let (diff, too_large) = capped_diff(diff);
    GitDiffResult {
        count: files.len(),
        summary: format_snapshot_summary(&files),
        counts: count_by_status(&files),
        files,
        diff,
        too_large,
    }
}

/// Fields of a `git_history` record, in `HISTORY_FORMAT`'s order.
const HISTORY_FIELDS: usize = 6;
/// A NUL leads each record and parts its fields. `%s` stops at a NUL and git refuses one in a
/// message, so a subject cannot forge a record, a field or a hash for the merge read's argv.
const HISTORY_FORMAT: &str = "--format=%x00%H%x00%h%x00%s%x00%cr%x00%cI%x00%P";

/// Empty list when there are no commits.
#[tauri::command(async)]
pub fn git_history(
    vault_path: String,
    limit: Option<u32>,
    path: Option<String>,
) -> Result<Vec<GitCommitInfo>, String> {
    crate::blocking::in_place(|| {
        let vault_dir = validate_vault_dir(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault_spec = vault_pathspec(&repo_root, &vault_dir);
        // The single-document path must lie inside the vault (`vault_document_path`).
        let pathspec = match path.as_deref().map(str::trim).filter(|p| !p.is_empty()) {
            Some(document) => vault_document_path(document, &vault_spec)?,
            None => vault_spec,
        };
        let max_count = limit.unwrap_or(10).max(1).to_string();

        let out = run_git(
            &repo_root,
            &[
                "-c",
                "core.quotepath=false",
                "log",
                "-z",
                &format!("--max-count={max_count}"),
                HISTORY_FORMAT,
                "--name-status",
                "--no-renames",
                "--",
                &pathspec,
            ],
        )?;
        if !out.success {
            // Zero commits and the like degrade to an empty list.
            return Ok(Vec::new());
        }
        let mut kinds = HashMap::new();
        let mut commits: Vec<GitCommitInfo> = log_records(&out.stdout, HISTORY_FIELDS)
            .into_iter()
            .filter_map(|record| {
                let &[hash, short_hash, subject, relative_time, iso_time, parents] =
                    record.fields.as_slice()
                else {
                    return None;
                };
                Some(GitCommitInfo {
                    hash: hash.to_string(),
                    short_hash: short_hash.to_string(),
                    subject: subject.to_string(),
                    relative_time: relative_time.to_string(),
                    iso_time: iso_time.to_string(),
                    is_merge: parents.split_whitespace().count() > 1,
                    files: record
                        .entries
                        .iter()
                        .filter_map(|&(code, path)| {
                            history_change_entry(code, path, &repo_root, &vault_dir, &mut kinds)
                        })
                        .collect(),
                })
            })
            .collect();
        let merges: Vec<&str> = commits
            .iter()
            .filter(|commit| commit.is_merge)
            .map(|commit| commit.hash.as_str())
            .collect();
        let mut brought_in = merge_files(&repo_root, &vault_dir, &pathspec, &merges, &mut kinds);
        for commit in commits.iter_mut().filter(|commit| commit.is_merge) {
            commit.files = brought_in.remove(&commit.hash).unwrap_or_default();
        }
        Ok(commits)
    })
}

/// What each listed merge brought onto its first-parent line, by full hash, read over those merges
/// alone: on the list's own walk `--diff-merges=first-parent` turns off git's history
/// simplification, listing every merge in the folder's history. A failed read gives no files.
fn merge_files(
    repo_root: &Path,
    vault_dir: &Path,
    pathspec: &str,
    merges: &[&str],
    kinds: &mut HashMap<String, KindSlug>,
) -> HashMap<String, Vec<ChangeEntry>> {
    let mut by_hash = HashMap::new();
    // Only a full hash reaches argv, whatever a parse let through.
    let hashes: Vec<&str> = merges
        .iter()
        .copied()
        .filter(|hash| valid_hash(hash))
        .collect();
    if hashes.is_empty() {
        return by_hash;
    }
    let mut args = vec![
        "-c",
        "core.quotepath=false",
        "log",
        "-z",
        "--no-walk",
        "--diff-merges=first-parent",
        "--format=%x00%H",
        "--name-status",
        "--no-renames",
        "--end-of-options",
    ];
    args.extend_from_slice(&hashes);
    args.extend_from_slice(&["--", pathspec]);
    let Ok(out) = run_git(repo_root, &args) else {
        return by_hash;
    };
    if !out.success {
        return by_hash;
    }
    for record in log_records(&out.stdout, 1) {
        let &[hash] = record.fields.as_slice() else {
            continue;
        };
        let files = record
            .entries
            .iter()
            .filter_map(|&(code, path)| {
                history_change_entry(code, path, repo_root, vault_dir, kinds)
            })
            .collect();
        by_hash.insert(hash.to_string(), files);
    }
    by_hash
}

/// One commit of `git log -z` output whose format leads with a NUL: its format fields, then its
/// `--name-status` entries as (status, path).
struct LogRecord<'a> {
    fields: Vec<&'a str>,
    entries: Vec<(&'a str, &'a str)>,
}

/// Splits `git log -z` output in one pass. Fields are taken by count, so an empty subject stays a
/// field; a status or path is never empty, so an empty token only ever starts a record.
/// `--no-renames` keeps every entry one status and one path.
fn log_records(stdout: &str, field_count: usize) -> Vec<LogRecord<'_>> {
    let mut records = Vec::new();
    let mut tokens = stdout.split('\0').peekable();
    while let Some(token) = tokens.next() {
        if !token.is_empty() {
            continue;
        }
        let fields: Vec<&str> = tokens.by_ref().take(field_count).collect();
        if fields.len() < field_count {
            break;
        }
        let mut entries = Vec::new();
        while let Some(code) = tokens.next_if(|token| !token.is_empty()) {
            let Some(path) = tokens.next_if(|token| !token.is_empty()) else {
                break;
            };
            // `-z` puts the newline that parts a commit's header from its entries on the first.
            entries.push((code.trim_start_matches('\n'), path));
        }
        records.push(LogRecord { fields, entries });
    }
    records
}

/// One `--name-status` entry. `kind` comes from the file on disk now, not the blob at that
/// commit, to avoid a `git show` per commit; deleted files get only a path slug.
fn history_change_entry(
    code: &str,
    path: &str,
    repo_root: &Path,
    vault_dir: &Path,
    kinds: &mut HashMap<String, KindSlug>,
) -> Option<ChangeEntry> {
    if path.is_empty() {
        return None;
    }
    let status = match code.chars().next()? {
        'A' => "added",
        'D' => "deleted",
        'R' => "renamed",
        _ => "modified",
    };
    let abs_path = repo_root.join(path);
    let mut kind = None;
    let mut slug = path_based_slug(vault_dir, &abs_path);
    if path.ends_with(".md") && status != "deleted" {
        let (k, s) = kinds
            .entry(path.to_string())
            .or_insert_with(|| read_kind_slug(&abs_path))
            .clone();
        if k.is_some() {
            kind = k;
        }
        if let Some(s) = s {
            slug = s;
        }
    }
    Some(ChangeEntry {
        path: path.to_string(),
        status: status.to_string(),
        kind,
        slug,
        renamed_from: None,
        read_at: None,
    })
}

/// What the patch of the folder is asked for: the folder, or its other changed documents when some
/// pass through a filter Atlas does not run, whose lines would be the stored form against the
/// document's own. One list per run: Windows starts no program with a longer command line than
/// 32,767 characters.
fn patch_paths<'a>(read: &'a FolderChanges, pathspec: &'a str) -> Vec<Vec<&'a str>> {
    const LONGEST: usize = 16 * 1024;
    if read.filtered.is_empty() && read.uncompared.is_empty() {
        return vec![vec![pathspec]];
    }
    let mut runs: Vec<Vec<&str>> = Vec::new();
    let mut length = LONGEST;
    for row in &read.rows {
        if read.filtered.binary_search(&row.path).is_ok() {
            continue;
        }
        let paths = || std::iter::once(&row.path).chain(&row.renamed_from);
        let more: usize = paths().map(|path| path.len() + 3).sum();
        if length + more > LONGEST {
            runs.push(Vec::new());
            length = 0;
        }
        length += more;
        if let Some(run) = runs.last_mut() {
            run.extend(paths().map(String::as_str));
        }
    }
    runs
}

#[tauri::command(async)]
pub fn git_diff(vault_path: String, include_patch: Option<bool>) -> Result<GitDiffResult, String> {
    crate::blocking::in_place(|| {
        let vault_dir = validate_vault_dir(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let pathspec = vault_pathspec(&repo_root, &vault_dir);

        let read = get_folder_changes(&repo_root, &pathspec)?;
        let changes = build_change_summary(&read.rows, &repo_root, &vault_dir);

        let diff = if include_patch == Some(false) {
            String::new()
        } else {
            // Falls back to the index when there is no HEAD.
            let runs = patch_paths(&read, &pathspec);
            let patch = |before: &[&str]| {
                let patches = runs.iter().map(|paths| {
                    run_git(&repo_root, &[before, paths].concat())
                        .ok()
                        .filter(|out| out.success)
                        .map(|out| out.stdout)
                });
                patches.collect::<Option<String>>()
            };
            patch(&["diff", "HEAD", "--"])
                .or_else(|| patch(&["diff", "--"]))
                .unwrap_or_default()
        };

        Ok(diff_result(changes, diff))
    })
}

/// One commit's vault-scope patch; separate from `git_diff`, which reads the
/// uncommitted tree, so each signature says what it asks.
#[tauri::command(async)]
pub fn git_commit_diff(vault_path: String, hash: String) -> Result<GitCommitDiffResult, String> {
    crate::blocking::in_place(|| {
        let vault_dir = validate_vault_dir(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let pathspec = vault_pathspec(&repo_root, &vault_dir);

        // Arrives as an argument, so strings that look like options (`--upload-pack=…`) are refused.
        let rev = hash.trim();
        if rev.is_empty() || !rev.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("commit hash must be hexadecimal".to_string());
        }

        let out = run_git(
            &repo_root,
            &[
                "show",
                "--format=",
                "--no-color",
                "--patch",
                // A merge's default combined diff holds only its conflict resolutions, often nothing.
                "--diff-merges=first-parent",
                rev,
                "--",
                &pathspec,
            ],
        )?;
        let (diff, too_large) = capped_diff(if out.success {
            out.stdout
        } else {
            String::new()
        });
        Ok(GitCommitDiffResult { diff, too_large })
    })
}
