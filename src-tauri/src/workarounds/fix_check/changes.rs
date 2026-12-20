//! What a fix changed against its base: the files it touched, their workarounds on both sides, and
//! its check files copied into the base worktree. A command of the fix wrote both worktrees, so
//! every file is read and written through `fix_sandbox::WrittenFolder`.

use std::path::Path;

use fix_sandbox::{PlainFile, UNTRUSTED_CODE, WrittenFolder};

use workaround_count::WorkaroundFinding;
use workaround_count::classify::is_counted_file;

use super::Classify;
use super::ground::git;

/// A file larger than this is not read: no source file a person keeps is this large.
const LARGEST_FILE: u64 = 4 * 1024 * 1024;

fn split_paths(out: &[u8]) -> impl Iterator<Item = String> + '_ {
    out.split(|byte| *byte == 0)
        .filter(|path| !path.is_empty())
        .map(|path| String::from_utf8_lossy(path).into_owned())
}

/// The repository-relative files the worktree differs in from `base_commit`, committed or not, new
/// files included, in path order.
pub(super) fn changed_files(worktree: &Path, base_commit: &str) -> Result<Vec<String>, String> {
    let tracked = git(
        worktree,
        &[
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            base_commit,
            "--",
        ],
    )?;
    let untracked = git(
        worktree,
        &["ls-files", "-z", "--others", "--exclude-standard"],
    )?;
    let mut files: Vec<String> = split_paths(&tracked)
        .chain(split_paths(&untracked))
        .collect();
    files.sort();
    files.dedup();
    Ok(files)
}

/// `folder` of the fix whose temporary folders sit in `temp_parent`, opened once.
pub(super) fn written(folder: &Path, temp_parent: &Path) -> Result<WrittenFolder, String> {
    WrittenFolder::open(folder, temp_parent)
        .map_err(|_| UNTRUSTED_CODE.to_string())?
        .ok_or_else(|| "worktree-gone".to_string())
}

/// The ordinary file at `path` in `folder` (no link, not too large), or none.
pub(super) fn plain_file(folder: &WrittenFolder, path: &str) -> Result<Option<PlainFile>, String> {
    folder
        .read(path, LARGEST_FILE)
        .map_err(|_| UNTRUSTED_CODE.to_string())
}

/// The workarounds of the counted files among `changed`, at `base_commit` and in the worktree.
pub(super) fn recount(
    worktree: &Path,
    folder: &WrittenFolder,
    base_commit: &str,
    changed: &[String],
    classify: Classify<'_>,
) -> Result<(Vec<WorkaroundFinding>, Vec<WorkaroundFinding>), String> {
    let mut before = Vec::new();
    let mut after = Vec::new();
    for path in changed.iter().filter(|path| is_counted_file(path)) {
        let old = git(worktree, &["show", &format!("{base_commit}:{path}")])
            .ok()
            .and_then(|bytes| String::from_utf8(bytes).ok());
        if let Some(text) = old {
            before.extend(classify(path, &text));
        }
        let new = plain_file(folder, path)?.and_then(|file| String::from_utf8(file.bytes).ok());
        if let Some(text) = new {
            after.extend(classify(path, &text));
        }
    }
    Ok((before, after))
}

/// Writes each check file of the fix into the base worktree `base` at the same path.
pub(super) fn copy_into(base: &WrittenFolder, files: &[(String, PlainFile)]) -> Result<(), String> {
    for (path, file) in files {
        base.write(path, file)
            .map_err(|_| UNTRUSTED_CODE.to_string())?;
    }
    Ok(())
}
