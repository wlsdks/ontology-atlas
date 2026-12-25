#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::path::Path;

use super::repo::{read_head, require_repo_root, valid_hash, vault_pathspec};
use super::runner::{hardened_repository, run_git};
use granted_vault::GrantedVault;
use shown_changes::changes::{
    ChangeEntry, KindSlug, SnapshotCounts, build_change_summary, count_by_status,
    format_snapshot_summary, get_folder_changes, path_based_slug, shown_kind_slug,
};
use shown_changes::named_commit::{NamedCommit, is_inside, vault_document_path};
use shown_changes::passages::words::WordCounts;
use shown_changes::passages::{CommitEntries, commit_versions, words_of};
use shown_changes::withheld::{GuardedChange, moved_by_commits};

pub(super) mod message;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod words_tests;

use message::MessageBody;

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
    /// The message below its subject, without its trailers.
    body: String,
    /// The body was longer than one row sends.
    body_cut: bool,
    author: String,
    /// The names of `Co-authored-by`, without their addresses and without the author's.
    co_authors: Vec<String>,
    /// `None` for a first commit, and for one whose parent a shallow clone left out.
    first_parent: Option<String>,
    /// Words added and removed in the folder's documents; `None` when one of them was not compared.
    words: Option<WordCounts>,
}

impl GitCommitInfo {
    fn named(&self) -> NamedCommit {
        NamedCommit {
            hash: self.hash.clone(),
            first_parent: self.first_parent.clone(),
            is_merge: self.is_merge,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitDiffResult {
    count: usize,
    files: Vec<ChangeEntry>,
    /// New files appear only in the list.
    diff: String,
    too_large: bool,
    /// What `files` changes in one line.
    summary: String,
    /// `files` by status, from the same entries as the list and the summary.
    counts: SnapshotCounts,
    /// Files the patch leaves out because a name, old or new, says they hold a secret, or because
    /// they hold what a missing secret file held.
    withheld: BTreeSet<String>,
}

/// One commit's vault-scope patch. The commit's files come with its `git_history` row, so this
/// carries no list, subject or counts of its own.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitCommitDiffResult {
    diff: String,
    too_large: bool,
    /// As [`GitDiffResult::withheld`].
    withheld: BTreeSet<String>,
}

/// The largest of this repository's 1,500 vault commits is 565 KB.
const MAX_TREE_DIFF_BYTES: usize = 2 * 1024 * 1024;

/// `diff`, or nothing when it is past [`MAX_TREE_DIFF_BYTES`], and whether it was.
fn capped_diff(diff: String) -> (String, bool) {
    let too_large = diff.len() > MAX_TREE_DIFF_BYTES;
    (if too_large { String::new() } else { diff }, too_large)
}

fn diff_result(files: Vec<ChangeEntry>, diff: String, withheld: BTreeSet<String>) -> GitDiffResult {
    let (diff, too_large) = capped_diff(diff);
    GitDiffResult {
        count: files.len(),
        summary: format_snapshot_summary(&files),
        counts: count_by_status(&files),
        files,
        diff,
        too_large,
        withheld,
    }
}

/// Fields of a `git_history` record, in `HISTORY_FORMAT`'s order.
const HISTORY_FIELDS: usize = 8;
/// A NUL leads each record and parts its fields. `%s` stops at a NUL and git refuses one in a
/// message, so no message can forge a record, a field or a hash for the merge read's argv.
const HISTORY_FORMAT: &str = "--format=%x00%H%x00%h%x00%s%x00%cr%x00%cI%x00%P%x00%an%x00%b";

/// The start of every `git log` that [`log_records`] reads, a first commit's files among them
/// whatever `log.showRoot` says.
pub(super) const LOG_WITH_FILES: [&str; 8] = [
    "-c",
    "core.quotepath=false",
    "-c",
    "log.showRoot=true",
    "log",
    "-z",
    "--name-status",
    "--no-renames",
];

/// Empty list when there are no commits.
#[tauri::command(async)]
pub fn git_history(
    vault_path: String,
    limit: Option<u32>,
    path: Option<String>,
) -> Result<Vec<GitCommitInfo>, String> {
    actor_kit::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let vault_spec = vault_pathspec(&repo_root, &vault_dir);
        // The single-document path must lie inside the vault (`vault_document_path`).
        let pathspec = match path.as_deref().map(str::trim).filter(|p| !p.is_empty()) {
            Some(document) => vault_document_path(document, &vault_spec)?,
            None => vault_spec,
        };
        read_history(
            &repo_root,
            &vault_dir,
            &pathspec,
            None,
            limit.unwrap_or(10).max(1),
        )
    })
}

/// The newest `limit` commits that touched `pathspec`, those `range` names or all `HEAD` has. A
/// range Git refuses, as before the first commit, is an empty list.
pub(super) fn read_history(
    repo_root: &Path,
    vault_dir: &Path,
    pathspec: &str,
    range: Option<&str>,
    limit: u32,
) -> Result<Vec<GitCommitInfo>, String> {
    let max_count = format!("--max-count={limit}");
    let mut args = LOG_WITH_FILES.to_vec();
    args.extend([max_count.as_str(), HISTORY_FORMAT, "--end-of-options"]);
    args.extend(range);
    args.extend(["--", pathspec]);
    let out = run_git(repo_root, &args)?;
    if !out.success {
        return Ok(Vec::new());
    }
    let mut kinds = HashMap::new();
    let mut commits: Vec<GitCommitInfo> = log_records(&out.stdout, HISTORY_FIELDS)
        .into_iter()
        .filter_map(|record| commit_info(&record, repo_root, vault_dir, &mut kinds))
        .collect();
    let merges: Vec<&str> = commits
        .iter()
        .filter(|commit| commit.is_merge)
        .map(|commit| commit.hash.as_str())
        .collect();
    let mut brought_in = merge_files(repo_root, vault_dir, pathspec, &merges, &mut kinds);
    for commit in commits.iter_mut().filter(|commit| commit.is_merge) {
        commit.files = brought_in.remove(&commit.hash).unwrap_or_default();
    }
    let named: Vec<NamedCommit> = commits.iter().map(GitCommitInfo::named).collect();
    let vault_spec = vault_pathspec(repo_root, vault_dir);
    let (withheld, uncommitted) = std::thread::scope(|scope| {
        // The commits of a range did not leave the files that are here now, so nothing is known of
        // those and no row takes a name from them.
        let uncommitted = scope.spawn(|| {
            range
                .is_none()
                .then(|| GuardedChange::uncommitted(repo_root, vault_dir, &vault_spec))
        });
        let withheld = moved_by_commits(repo_root, &vault_spec, &named);
        (withheld, uncommitted.join())
    });
    // What a partial clone cannot tell is withheld, and the rows stay.
    let withheld: Vec<BTreeSet<String>> = withheld
        .into_iter()
        .zip(&commits)
        .map(|(names, commit)| {
            let every = || commit.files.iter().map(|file| file.path.clone());
            names.unwrap_or_else(|| every().collect())
        })
        .collect();
    let uncommitted = uncommitted.ok().flatten().and_then(Result::ok);
    withhold_names(
        repo_root,
        vault_dir,
        &mut commits,
        &withheld,
        uncommitted.as_ref(),
    );
    let old_names = if pathspec == vault_spec {
        vec![OldName::None; commits.len()]
    } else {
        old_names(repo_root, &vault_spec, &commits, &named)
    };
    count_words(repo_root, &mut commits, &withheld, &old_names);
    Ok(commits)
}

/// Takes `kind` and `slug` from the rows of a withheld file. They were read from the file as it is
/// now, which is what the last change of it left: that change withholds them in every row.
fn withhold_names(
    repo_root: &Path,
    vault_dir: &Path,
    commits: &mut [GitCommitInfo],
    withheld: &[BTreeSet<String>],
    uncommitted: Option<&GuardedChange>,
) {
    let is_moved_now =
        |path: &String| uncommitted.is_none_or(|change| change.withheld().contains(path));
    let mut last_change: HashMap<String, bool> = HashMap::new();
    for (commit, withheld) in commits.iter_mut().zip(withheld) {
        for file in &mut commit.files {
            let is_withheld = withheld.contains(&file.path);
            let was_last = *last_change
                .entry(file.path.clone())
                .or_insert_with(|| is_withheld || is_moved_now(&file.path));
            if is_withheld || was_last {
                file.kind = None;
                file.slug = path_based_slug(vault_dir, &repo_root.join(&file.path));
            }
        }
    }
}

/// The name a document had where a commit renamed it.
#[derive(Clone)]
enum OldName {
    None,
    Known(String),
    /// Git could not pair the commit's files, so the words of the document are not counted.
    Unread,
}

/// Where a rename gave one document its name in the folder, the name it had, for each of `commits`.
/// Its own history lists only the new one, and every word would read as added.
fn old_names(
    repo_root: &Path,
    vault_spec: &str,
    commits: &[GitCommitInfo],
    named: &[NamedCommit],
) -> Vec<OldName> {
    commits
        .iter()
        .zip(named)
        .map(|(commit, named)| {
            let [file] = commit.files.as_slice() else {
                return OldName::None;
            };
            if file.status != "added" {
                return OldName::None;
            }
            match GuardedChange::of_commit(repo_root, vault_spec, named) {
                Ok(change) if !change.is_unpaired => change
                    .renamed_from(&file.path)
                    .filter(|old| is_inside(old, vault_spec))
                    .map_or(OldName::None, |old| OldName::Known(old.to_string())),
                _ => OldName::Unread,
            }
        })
        .collect()
}

/// The words of every listed commit, all their documents read in one batch. A read that fails
/// leaves them uncounted and the rows whole.
fn count_words(
    repo_root: &Path,
    commits: &mut [GitCommitInfo],
    withheld: &[BTreeSet<String>],
    old_names: &[OldName],
) {
    let listed: Vec<CommitEntries<'_>> = commits
        .iter()
        .zip(withheld)
        .zip(old_names)
        .map(|((commit, withheld), old_name)| CommitEntries {
            hash: &commit.hash,
            first_parent: commit.first_parent.as_deref(),
            entries: commit
                .files
                .iter()
                .map(|file| (status_letter(&file.status), file.path.as_str()))
                .chain(match old_name {
                    OldName::Known(old) => Some(('D', old.as_str())),
                    OldName::None | OldName::Unread => None,
                })
                .collect(),
            withheld,
        })
        .collect();
    // A shallow clone's last commit names no parent, so all it holds would read as added.
    let is_shallow = commits.iter().any(|commit| commit.first_parent.is_none())
        && hardened_repository(repo_root)
            .facts()
            .is_ok_and(|facts| facts.is_some_and(|facts| facts.shallow));
    let Ok(versions) = commit_versions(repo_root, &listed) else {
        return;
    };
    for ((commit, versions), old_name) in commits.iter_mut().zip(versions).zip(old_names) {
        let is_whole = !is_shallow || commit.first_parent.is_some();
        let is_paired = !matches!(old_name, OldName::Unread);
        commit.words = words_of(&versions).filter(|_| is_whole && is_paired);
    }
}

fn status_letter(status: &str) -> char {
    match status {
        "added" => 'A',
        "deleted" => 'D',
        _ => 'M',
    }
}

fn commit_info(
    record: &LogRecord<'_>,
    repo_root: &Path,
    vault_dir: &Path,
    kinds: &mut HashMap<String, KindSlug>,
) -> Option<GitCommitInfo> {
    let &[
        hash,
        short_hash,
        subject,
        relative_time,
        iso_time,
        parents,
        author,
        body,
    ] = record.fields.as_slice()
    else {
        return None;
    };
    let message = MessageBody::read(body, author);
    let mut parents = parents.split_whitespace();
    let first_parent = parents.next().map(str::to_string);
    Some(GitCommitInfo {
        hash: hash.to_string(),
        short_hash: short_hash.to_string(),
        subject: subject.to_string(),
        relative_time: relative_time.to_string(),
        iso_time: iso_time.to_string(),
        is_merge: parents.next().is_some(),
        files: record
            .entries
            .iter()
            .filter_map(|&(code, path)| {
                history_change_entry(code, path, repo_root, vault_dir, kinds)
            })
            .collect(),
        body: message.text,
        body_cut: message.cut,
        author: author.to_string(),
        co_authors: message.co_authors,
        first_parent,
        words: None,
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
    let mut args = LOG_WITH_FILES.to_vec();
    args.extend([
        "--no-walk",
        "--diff-merges=first-parent",
        "--format=%x00%H",
        "--end-of-options",
    ]);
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
pub(super) struct LogRecord<'a> {
    pub(super) fields: Vec<&'a str>,
    pub(super) entries: Vec<(&'a str, &'a str)>,
}

/// Splits `git log -z` output in one pass. Fields are taken by count, so an empty subject stays a
/// field; a status or path is never empty, so an empty token only ever starts a record.
/// `--no-renames` keeps every entry one status and one path.
pub(super) fn log_records(stdout: &str, field_count: usize) -> Vec<LogRecord<'_>> {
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
    if status != "deleted" {
        let (k, s) = kinds
            .entry(path.to_string())
            .or_insert_with(|| shown_kind_slug(path, &abs_path, vault_dir))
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

#[tauri::command(async)]
pub fn git_diff(vault_path: String, include_patch: Option<bool>) -> Result<GitDiffResult, String> {
    actor_kit::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let pathspec = vault_pathspec(&repo_root, &vault_dir);

        let read = get_folder_changes(&repo_root, &pathspec)?;
        let guard = GuardedChange::uncommitted(&repo_root, &vault_dir, &pathspec)?;
        let changes = build_change_summary(&read.rows, &repo_root, &vault_dir, guard.withheld());

        let diff = if include_patch == Some(false) {
            String::new()
        } else {
            // Falls back to the index when there is no HEAD.
            let has_head = read_head(&repo_root)?.is_some();
            let args: &[&str] = if has_head {
                &["diff", "HEAD"]
            } else {
                &["diff"]
            };
            // Their patch would be the stored form against the document's own text.
            let unread = [read.filtered, read.uncompared].concat();
            guard.patch(&repo_root, args, &pathspec, &unread)?
        };

        Ok(diff_result(changes, diff, guard.withheld_in(&pathspec)))
    })
}

/// One commit's vault-scope patch; separate from `git_diff`, which reads the
/// uncommitted tree, so each signature says what it asks.
#[tauri::command(async)]
pub fn git_commit_diff(vault_path: String, hash: String) -> Result<GitCommitDiffResult, String> {
    actor_kit::blocking::in_place(|| {
        let vault_dir = GrantedVault::named_or_code(&vault_path)?;
        let repo_root = require_repo_root(&vault_dir)?;
        let pathspec = vault_pathspec(&repo_root, &vault_dir);

        // Arrives as an argument, so strings that look like options (`--upload-pack=…`) are refused.
        let rev = hash.trim();
        if rev.is_empty() || !rev.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err("commit hash must be hexadecimal".to_string());
        }

        let commit = NamedCommit::read(&repo_root, rev)?;
        let guard = GuardedChange::of_commit(&repo_root, &pathspec, &commit)?;
        // A merge's default combined diff holds only its conflict resolutions, often nothing.
        let shown = [
            "show",
            "--format=",
            "--no-color",
            "--diff-merges=first-parent",
            &commit.hash,
        ];
        let (diff, too_large) = capped_diff(guard.patch(&repo_root, &shown, &pathspec, &[])?);
        Ok(GitCommitDiffResult {
            diff,
            too_large,
            withheld: guard.withheld_in(&pathspec),
        })
    })
}
