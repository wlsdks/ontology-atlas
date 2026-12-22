//! Where a fix stands on disk, read through the fix list's own lookup: its worktree, branch and
//! base commit, and the detached worktree of that base the check runs in. The check conversation
//! writes in that worktree, so the app never asks Git inside it which repository it is: it makes
//! it from the checked-out folder, each time at a new place, and deletes it, record and all.

use std::path::{Path, PathBuf};
use std::process::{Output, Stdio};

use super::super::fix_worktree::{
    FixStarts, located, new_check_place, pinned_args, remove_check_worktrees,
};
use super::staging;

/// A fix found on disk.
pub(super) struct FixGround {
    /// The checked-out folder the fix was made from: every `git` that makes or removes the check
    /// worktree runs here.
    pub(super) repo_root: PathBuf,
    pub(super) worktree: PathBuf,
    pub(super) branch: String,
    /// The commit the branch was made from.
    pub(super) base_commit: String,
}

fn run(cwd: &Path, args: &[&str]) -> Result<Output, String> {
    let failed = |reason: String| format!("worktree-failed:{reason}");
    let mut command = crate::git::git_command(cwd, args).map_err(failed)?;
    command.env("LC_ALL", "C").stdin(Stdio::null());
    let output = command
        .output()
        .map_err(|error| failed(error.to_string()))?;
    crate::git::checked_output(&command, output).map_err(failed)
}

/// `git` in `cwd`, its output on success.
pub(super) fn git(cwd: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let output = run(cwd, args)?;
    if output.status.success() {
        Ok(output.stdout)
    } else {
        let said = String::from_utf8_lossy(&output.stderr);
        Err(format!(
            "worktree-failed:{}",
            said.lines().next().unwrap_or("git").trim()
        ))
    }
}

/// The fix `fix_id` names, as the fix list reads it from Git, with the commit it was made from.
pub(super) fn locate(
    starts: &FixStarts,
    fixes_root: &Path,
    fix_id: &str,
) -> Result<FixGround, String> {
    let fix = located(starts, fixes_root, fix_id)?;
    if fix.base_commit.is_empty() {
        return Err("worktree-failed:no-base".to_string());
    }
    Ok(FixGround {
        repo_root: fix.repo_root,
        worktree: fix.worktree,
        branch: fix.branch,
        base_commit: fix.base_commit,
    })
}

/// A file larger than this is not committed, nor a change larger than `LARGEST_CHANGE` in all.
const LARGEST_FILE: u64 = 10 * 1024 * 1024;
const LARGEST_CHANGE: u64 = 50 * 1024 * 1024;

/// Why Atlas did not commit a fix, in the code the page reads (`fix-not-committed`).
fn not_committed(why: &str, path: &str) -> String {
    format!("fix-not-committed:{why}:{path}")
}

/// Commits what the fix worktree holds on the fix branch, when anything changed, and answers the
/// branch's commit: the agent's own sandbox keeps Git's folders closed to it, so its changes are
/// uncommitted. Atlas stages each changed path itself (`staging::read_entry`), never `git add`
/// over a tree a job of the agent may still change: an ordinary file's bytes from the descriptor
/// its type and size came from, a link as its target's name. Anything else, a file over
/// `LARGEST_FILE`, a change over `LARGEST_CHANGE` or a file Git would pass through a filter refuses
/// the commit, and nothing is staged.
/// A change to an agent's or a tool's settings (`staging::is_settings_path`) stays out and is
/// answered beside the commit. The app's hardened Git runs no hook or monitor the worktree could
/// name.
pub(super) fn commit(fix: &FixGround) -> Result<(String, Vec<String>), String> {
    let pinned = Pinned::at(&fix.repo_root, &fix.worktree)?;
    let (paths, left_out) = staging::changed_paths(&pinned.git(&STATUS)?);
    // Atlas stores the bytes as they are, so a file that has a filter, the person's own too, would
    // be stored in the form the filter exists to keep out of Git.
    if let Some(path) = pinned.filtered(&paths)?.first() {
        return Err(not_committed("filtered", path));
    }
    let mut entries = Vec::new();
    let mut total = 0;
    for path in paths {
        let entry = staging::read_entry(&fix.worktree, &path, LARGEST_FILE).map_err(|refusal| {
            let why = match refusal {
                staging::Refusal::NotAFile => "not-a-file",
                staging::Refusal::TooLarge => "too-large",
            };
            not_committed(why, &path)
        })?;
        if let staging::Entry::File { bytes, .. } = &entry {
            total += bytes.len() as u64;
            if total > LARGEST_CHANGE {
                return Err(not_committed("too-large", &path));
            }
        }
        entries.push((path, entry));
    }
    let mut index_info = Vec::new();
    for (path, entry) in entries {
        let (mode, id) = match entry {
            staging::Entry::File { bytes, executable } => (
                if executable { "100755" } else { "100644" },
                pinned.store(&bytes)?,
            ),
            staging::Entry::Link { target } => ("120000", pinned.store(&target)?),
            staging::Entry::Gone => ("0", pinned.null_id()?),
        };
        index_info.extend_from_slice(format!("{mode} {id}\t{path}").as_bytes());
        index_info.push(0);
    }
    if !index_info.is_empty() {
        pinned.with_input(&["update-index", "-z", "--index-info"], &index_info)?;
    }
    if !pinned
        .run(&["diff", "--cached", "--quiet"])?
        .status
        .success()
    {
        let message = format!("fix: {} (an Atlas fix conversation)", fix.branch);
        pinned.git(&["commit", "--quiet", "--no-verify", "--message", &message])?;
    }
    Ok((tip(fix)?, left_out))
}

/// Every changed path of a worktree, untracked ones each named, renames as a deletion and an
/// addition.
const STATUS: [&str; 5] = [
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
    "--no-renames",
];

/// Whether the fix worktree holds a change its commit would carry and has not: what the commit
/// leaves out (`staging::changed_paths`) does not count.
pub(crate) fn holds_work(repo_root: &Path, worktree: &Path) -> Result<bool, String> {
    let pinned = Pinned::at(repo_root, worktree)?;
    Ok(!staging::changed_paths(&pinned.git(&STATUS)?).0.is_empty())
}

/// `git` on one worktree, pinned to its verified records (`pinned_args`) and run from the
/// checked-out folder, never from inside the worktree.
pub(super) struct Pinned<'a> {
    repo_root: &'a Path,
    options: [String; 2],
}

impl<'a> Pinned<'a> {
    pub(super) fn at(repo_root: &'a Path, worktree: &Path) -> Result<Self, String> {
        Ok(Self {
            repo_root,
            options: pinned_args(repo_root, worktree)?,
        })
    }

    fn args<'b>(&'b self, args: &[&'b str]) -> Vec<&'b str> {
        let mut all: Vec<&str> = self.options.iter().map(String::as_str).collect();
        all.extend_from_slice(args);
        all
    }

    fn run(&self, args: &[&str]) -> Result<Output, String> {
        run(self.repo_root, &self.args(args))
    }

    pub(super) fn git(&self, args: &[&str]) -> Result<Vec<u8>, String> {
        git(self.repo_root, &self.args(args))
    }

    fn with_input(&self, args: &[&str], input: &[u8]) -> Result<Vec<u8>, String> {
        with_input(self.repo_root, &self.args(args), input)
    }

    /// Which of `paths` Git would store through a program.
    fn filtered(&self, paths: &[String]) -> Result<Vec<String>, String> {
        let stored = hardened_git::Filtered::StoredByAny(paths);
        crate::git::filtered_files(self.repo_root, &self.options, stored)
            .map_err(|reason| format!("worktree-failed:{reason}"))
    }

    /// Writes `bytes` into the repository's objects as they are, no filter applied; answers the id.
    fn store(&self, bytes: &[u8]) -> Result<String, String> {
        let out = self.with_input(&["hash-object", "-w", "--no-filters", "--stdin"], bytes)?;
        Ok(String::from_utf8_lossy(&out).trim().to_string())
    }

    /// The id that removes a path from the index, as long as the repository's object ids.
    fn null_id(&self) -> Result<String, String> {
        let format = self.git(&["rev-parse", "--show-object-format"])?;
        let width = if String::from_utf8_lossy(&format).trim() == "sha256" {
            64
        } else {
            40
        };
        Ok("0".repeat(width))
    }
}

/// `git` in `cwd` with `input` on its standard input, its output on success.
fn with_input(cwd: &Path, args: &[&str], input: &[u8]) -> Result<Vec<u8>, String> {
    use std::io::Write as _;
    let mut command =
        crate::git::git_command(cwd, args).map_err(|reason| format!("worktree-failed:{reason}"))?;
    let mut child = command
        .env("LC_ALL", "C")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("worktree-failed:{error}"))?;
    // Written from its own thread, so a large input cannot stall against a full output pipe.
    let mut stdin = child.stdin.take().ok_or("worktree-failed:stdin")?;
    let input = input.to_vec();
    let writer = std::thread::spawn(move || stdin.write_all(&input));
    let output = child
        .wait_with_output()
        .map_err(|error| format!("worktree-failed:{error}"))?;
    let output = crate::git::checked_output(&command, output)
        .map_err(|reason| format!("worktree-failed:{reason}"))?;
    let written = writer
        .join()
        .map_err(|_| "worktree-failed:stdin".to_string())?;
    if output.status.success() && written.is_ok() {
        Ok(output.stdout)
    } else {
        let said = String::from_utf8_lossy(&output.stderr);
        Err(format!(
            "worktree-failed:{}",
            said.lines().next().unwrap_or("git").trim()
        ))
    }
}

/// The fix branch's commit, read in the checked-out folder.
pub(super) fn tip(fix: &FixGround) -> Result<String, String> {
    let reference = format!("refs/heads/{}^{{commit}}", fix.branch);
    let out = git(
        &fix.repo_root,
        &["rev-parse", "--verify", "--quiet", &reference],
    )?;
    Ok(String::from_utf8_lossy(&out).trim().to_string())
}

/// A fresh detached worktree of the fix's base commit, made from the checked-out folder at a new
/// place in the fix's folder (`new_check_place`), and its path. The last check's worktrees go
/// first, and their places are never used again: a job a check conversation left running can
/// still write where that conversation could.
pub(super) fn ready_base(fix: &FixGround) -> Result<PathBuf, String> {
    remove_check_worktrees(&fix.repo_root, &fix.worktree)?;
    let base = new_check_place(&fix.worktree)?;
    let path = base.to_string_lossy();
    git(
        &fix.repo_root,
        &[
            "worktree",
            "add",
            "--detach",
            "--quiet",
            &path,
            &fix.base_commit,
        ],
    )
    .inspect_err(|_| {
        let _ = std::fs::remove_dir(&base);
    })?;
    Ok(base)
}

/// Removes the check worktrees once judged; a new check makes another.
pub(super) fn drop_base(fix: &FixGround) {
    let _ = remove_check_worktrees(&fix.repo_root, &fix.worktree);
}
