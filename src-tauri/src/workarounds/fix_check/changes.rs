//! What a fix changed against its base: the files it touched, their workarounds on both sides, and
//! its check files copied into the base worktree.

use std::fs;
use std::path::{Component, Path, PathBuf};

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

/// `path` under `root` when it is a plain relative path to an ordinary file (no link, not too
/// large).
pub(super) fn regular_file(root: &Path, path: &str) -> Option<PathBuf> {
    let relative = Path::new(path);
    if !relative
        .components()
        .all(|part| matches!(part, Component::Normal(_)))
    {
        return None;
    }
    let mut full = root.to_path_buf();
    for part in relative.components() {
        full.push(part);
        if fs::symlink_metadata(&full).ok()?.is_symlink() {
            return None;
        }
    }
    let meta = fs::symlink_metadata(&full).ok()?;
    (meta.is_file() && meta.len() <= LARGEST_FILE).then_some(full)
}

/// The workarounds of the counted files among `changed`, at `base_commit` and in the worktree.
pub(super) fn recount(
    worktree: &Path,
    base_commit: &str,
    changed: &[String],
    classify: Classify<'_>,
) -> (Vec<WorkaroundFinding>, Vec<WorkaroundFinding>) {
    let mut before = Vec::new();
    let mut after = Vec::new();
    for path in changed.iter().filter(|path| is_counted_file(path)) {
        let old = git(worktree, &["show", &format!("{base_commit}:{path}")])
            .ok()
            .and_then(|bytes| String::from_utf8(bytes).ok());
        if let Some(text) = old {
            before.extend(classify(path, &text));
        }
        let new = regular_file(worktree, path).and_then(|full| fs::read_to_string(full).ok());
        if let Some(text) = new {
            after.extend(classify(path, &text));
        }
    }
    (before, after)
}

/// Copies each check file from the fix's worktree into the base worktree at the same path. A
/// folder on the way that leads out of the base worktree (a link in the base commit) refuses.
pub(super) fn copy_into(worktree: &Path, base: &Path, files: &[String]) -> Result<(), String> {
    let base_root = fs::canonicalize(base).map_err(|error| format!("worktree-failed:{error}"))?;
    for path in files {
        let Some(from) = regular_file(worktree, path) else {
            continue;
        };
        let outside = || format!("worktree-failed:outside-base:{path}");
        let mut to = base_root.clone();
        for part in Path::new(path).components() {
            to.push(part);
            match fs::symlink_metadata(&to) {
                Ok(meta) if meta.is_symlink() => return Err(outside()),
                Ok(_) => {}
                Err(_) if to.as_path() != base_root.join(path) => {
                    fs::create_dir(&to).map_err(|error| format!("worktree-failed:{error}"))?;
                }
                Err(_) => {}
            }
        }
        fs::copy(&from, &to).map_err(|error| format!("worktree-failed:{error}"))?;
    }
    Ok(())
}
