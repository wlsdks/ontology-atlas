//! What a fix changed against its base, read from Git's objects only: the commit Atlas made of the
//! fix (`ground::commit`) against the commit it started from. Nothing here opens a file in a
//! worktree an agent wrote in, so a file swapped for a link there is a link in the commit and is
//! never followed.

use std::path::Path;

use workaround_count::WorkaroundFinding;
use workaround_count::classify::is_counted_file;

use super::Classify;
use super::ground::git;
use crate::git::LocalRun;

/// A file larger than this is not read: no source file a person keeps is this large.
const LARGEST_FILE: usize = 4 * 1024 * 1024;

/// Git's mode for an ordinary file, executable or not; a link, a submodule or no file is none.
fn is_regular(mode: &str) -> bool {
    mode == "100644" || mode == "100755"
}

/// A file the fix touched, and whether it is an ordinary file before and after.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Changed {
    pub(super) path: String,
    pub(super) regular_before: bool,
    pub(super) regular_after: bool,
}

/// The files `tip` differs in from `base_commit`, in path order, read in the checked-out folder.
pub(super) fn changed_files(
    repo_root: &Path,
    base_commit: &str,
    tip: &str,
) -> Result<Vec<Changed>, String> {
    let raw = git(
        repo_root,
        LocalRun::Read,
        &[
            "diff",
            "--raw",
            "-z",
            "--no-renames",
            "--no-abbrev",
            base_commit,
            tip,
            "--",
        ],
    )?;
    // `:<old mode> <new mode> <old id> <new id> <status>` then the path, each ended by NUL.
    let mut fields = raw
        .split(|byte| *byte == 0)
        .filter(|field| !field.is_empty());
    let mut files = Vec::new();
    while let (Some(head), Some(path)) = (fields.next(), fields.next()) {
        let head = String::from_utf8_lossy(head);
        let mut modes = head.trim_start_matches(':').split(' ');
        let (Some(before), Some(after)) = (modes.next(), modes.next()) else {
            continue;
        };
        files.push(Changed {
            path: String::from_utf8_lossy(path).into_owned(),
            regular_before: is_regular(before),
            regular_after: is_regular(after),
        });
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}

/// The text of `path` in `commit`, unless it is too large or not text.
fn text_at(repo_root: &Path, commit: &str, path: &str) -> Option<String> {
    let bytes = git(
        repo_root,
        LocalRun::Read,
        &["cat-file", "blob", &format!("{commit}:{path}")],
    )
    .ok()?;
    (bytes.len() <= LARGEST_FILE)
        .then(|| String::from_utf8(bytes).ok())
        .flatten()
}

/// The workarounds of the counted ordinary files among `changed`, at `base_commit` and at `tip`.
pub(super) fn recount(
    repo_root: &Path,
    base_commit: &str,
    tip: &str,
    changed: &[Changed],
    classify: Classify<'_>,
) -> (Vec<WorkaroundFinding>, Vec<WorkaroundFinding>) {
    let mut before = Vec::new();
    let mut after = Vec::new();
    for file in changed.iter().filter(|file| is_counted_file(&file.path)) {
        let path = file.path.as_str();
        if let Some(text) = file
            .regular_before
            .then(|| text_at(repo_root, base_commit, path))
            .flatten()
        {
            before.extend(classify(path, &text));
        }
        if let Some(text) = file
            .regular_after
            .then(|| text_at(repo_root, tip, path))
            .flatten()
        {
            after.extend(classify(path, &text));
        }
    }
    (before, after)
}

/// Writes each check file as `tip` holds it into the base worktree, through Git, which writes no
/// path through a link, pinned to the base's own records (`ground::Pinned`). The app's Git reads
/// every path literally (`--literal-pathspecs`).
pub(super) fn fill_base(
    repo_root: &Path,
    base: &Path,
    tip: &str,
    files: &[String],
) -> Result<(), String> {
    if files.is_empty() {
        return Ok(());
    }
    let mut args = vec!["checkout", tip, "--"];
    args.extend(files.iter().map(String::as_str));
    super::ground::Pinned::at(repo_root, base)?.git(LocalRun::Write, &args)?;
    Ok(())
}
