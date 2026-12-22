//! The Git reads the count makes, each through the app's hardened runner: the files of the working
//! tree, the checked-out commit, a commit's tree, blobs, the first-parent line and the local clock.

use std::path::Path;
use std::process::Stdio;

use hardened_git::{BlobAt, CommitId, RepoPath};

use crate::coded_error::coded;

/// One read's standard output; a refusal is `git-command-failed` with what Git said.
fn git_bytes(root: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let mut command = crate::git::git_command(root, args)?;
    command.env("LC_ALL", "C").stdin(Stdio::null());
    let output = command
        .output()
        .map_err(|error| coded("git-not-runnable", error))?;
    let output = crate::git::checked_output(&command, output)?;
    if !output.status.success() {
        return Err(coded(
            "git-command-failed",
            String::from_utf8_lossy(&output.stderr).trim(),
        ));
    }
    Ok(output.stdout)
}

fn nul_separated(bytes: &[u8]) -> Vec<String> {
    bytes
        .split(|byte| *byte == 0)
        .filter(|name| !name.is_empty())
        .map(|name| String::from_utf8_lossy(name).into_owned())
        .collect()
}

/// The files of the checked-out working tree: tracked ones and new ones Git does not ignore.
pub(in crate::workarounds) fn working_tree_files(root: &Path) -> Result<Vec<String>, String> {
    let listed = git_bytes(
        root,
        &[
            "ls-files",
            "-z",
            "--cached",
            "--others",
            "--exclude-standard",
        ],
    )?;
    let mut files = nul_separated(&listed);
    // A file both tracked and changed is listed once per stage it has.
    files.dedup();
    Ok(files)
}

/// The checked-out commit; `None` before the first one.
pub(in crate::workarounds) fn head(root: &Path) -> Result<Option<String>, String> {
    let head = crate::git::hardened_repository(root)
        .head()
        .map_err(|error| coded("git-command-failed", error))?;
    Ok(head.map(|commit| commit.as_str().to_string()))
}

/// One file of a commit's tree.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::workarounds) struct TreeFile {
    pub(in crate::workarounds) blob: String,
    pub(in crate::workarounds) size: u64,
    pub(in crate::workarounds) path: String,
}

/// The regular files of `commit`'s whole tree with their blob ids and sizes; links and submodules
/// are left out.
pub(in crate::workarounds) fn tree_files(
    root: &Path,
    commit: &str,
) -> Result<Vec<TreeFile>, String> {
    let listed = git_bytes(root, &["ls-tree", "-r", "-l", "-z", "--full-tree", commit])?;
    Ok(nul_separated(&listed)
        .into_iter()
        .filter_map(|entry| {
            let (fields, path) = entry.split_once('\t')?;
            let mut fields = fields.split_whitespace();
            let mode = fields.next()?;
            let kind = fields.next()?;
            let blob = fields.next()?;
            let size = fields.next()?.parse().ok()?;
            (kind == "blob" && matches!(mode, "100644" | "100755")).then(|| TreeFile {
                blob: blob.to_string(),
                size,
                path: path.to_string(),
            })
        })
        .collect())
}

/// The bytes of each file of `commit`, in the order asked; `None` for one Git could not give.
pub(in crate::workarounds) fn blobs(
    root: &Path,
    commit: &str,
    paths: &[&str],
) -> Result<Vec<Option<Vec<u8>>>, String> {
    let Some(commit) = CommitId::new(commit) else {
        return Err(coded("git-command-failed", "not a commit id"));
    };
    let asked: Vec<Option<BlobAt>> = paths
        .iter()
        .map(|path| {
            // A name with a line break would end the batch's line early.
            RepoPath::new(path)
                .filter(|_| !path.contains('\n'))
                .map(|path| BlobAt {
                    commit: commit.clone(),
                    path,
                })
        })
        .collect();
    let readable: Vec<BlobAt> = asked.iter().flatten().cloned().collect();
    let mut read = crate::git::hardened_repository(root)
        .blobs(&readable)
        .map_err(|error| coded("git-command-failed", error))?
        .into_iter();
    Ok(asked
        .iter()
        .map(|blob| blob.as_ref().and_then(|_| read.next().flatten()))
        .collect())
}

/// One commit of the first-parent line: its id and the day it was committed, on the local clock.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(in crate::workarounds) struct LineCommit {
    pub(in crate::workarounds) id: String,
    /// `YYYY-MM-DD`.
    pub(in crate::workarounds) local_day: String,
}

/// `HEAD`'s first-parent line, newest first, each commit with its local commit day.
pub(in crate::workarounds) fn first_parent_line(root: &Path) -> Result<Vec<LineCommit>, String> {
    let listed = git_bytes(
        root,
        &[
            "log",
            "-z",
            "--first-parent",
            "--format=%H%x1f%cd",
            "--date=format-local:%Y-%m-%d",
            "HEAD",
            "--",
        ],
    )?;
    Ok(nul_separated(&listed)
        .into_iter()
        .filter_map(|record| {
            let (id, day) = record.trim().split_once('\u{1f}')?;
            Some(LineCommit {
                id: id.to_string(),
                local_day: day.trim().to_string(),
            })
        })
        .collect())
}

/// What Git says the time is, as epoch seconds and the local offset in seconds: `git var` prints
/// the identity a commit made now would carry, which ends in both.
pub(in crate::workarounds) fn local_now(root: &Path) -> Option<(i64, i32)> {
    let ident = git_bytes(root, &["var", "GIT_COMMITTER_IDENT"]).ok()?;
    let ident = String::from_utf8_lossy(&ident);
    let mut tail = ident.trim().rsplitn(3, ' ');
    let offset = tail.next()?;
    let seconds = tail.next()?.parse().ok()?;
    let (sign, digits) = match offset.as_bytes().first()? {
        b'+' => (1, offset.get(1..)?),
        b'-' => (-1, offset.get(1..)?),
        _ => return None,
    };
    let hours: i32 = digits.get(..2)?.parse().ok()?;
    let minutes: i32 = digits.get(2..4)?.parse().ok()?;
    Some((seconds, sign * (hours * 3600 + minutes * 60)))
}
