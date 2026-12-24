use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use super::agent_processes::AgentProcess;
use super::agent_roll::Agents;
use super::git_read::read_admin_file;
use super::worktrees::lock::{parse_lock_reason, process_start};

/// Files whose modified time moves when a worktree commits, switches branch, or is locked.
const PER_WORKTREE_FILES: &[&str] = &["HEAD", "locked", "logs/HEAD"];
const REPOSITORY_FILES: &[&str] = &["HEAD", "config", "logs/HEAD", "packed-refs", "worktrees"];
/// A merge landed by `git fetch origin main:main` moves only the base's loose ref, and a plain
/// fetch only `origin/<base>`'s.
const REMOTE_HEAD_PREFIX: &str = "ref: refs/remotes/origin/";

/// `repository_stamp`, and which agent works in which worktree folder
/// or left it, and how. Reads no content beyond the
/// `.git` pointer, `origin/HEAD`, the lock reasons and each record's `gitdir`.
pub(super) fn admin_fingerprint(root: &Path, agents: &Agents) -> Option<String> {
    let common = common_dir(root)?;
    let mut folders: Vec<PathBuf> = vec![root.to_path_buf()];
    for id in &worktree_ids(&common) {
        let gitdir = read_admin_file(&common.join("worktrees").join(id).join("gitdir"));
        let folder = gitdir
            .as_deref()
            .and_then(|text| Path::new(text.trim()).parent());
        // A removed worktree keeps its folder, so work there never counts for its parent.
        folders.extend(
            folder.map(|folder| {
                crate::verbatim::canonicalize(folder).unwrap_or_else(|_| folder.into())
            }),
        );
    }
    let worktree_of = |agent: &AgentProcess| {
        folders
            .iter()
            .filter(|folder| agent.folder.starts_with(folder))
            .max_by_key(|folder| folder.components().count())
    };
    let mut placed: Vec<(u32, &PathBuf)> = (agents.at_work.iter())
        .filter_map(|agent| Some((agent.pid, worktree_of(agent)?)))
        .collect();
    placed.sort();
    placed.dedup();
    let left: Vec<_> = (agents.left.iter())
        .filter_map(|left| Some((left, worktree_of(&left.agent)?)))
        .collect();
    let mut hasher = DefaultHasher::new();
    repository_stamp(&common).hash(&mut hasher);
    placed.hash(&mut hasher);
    left.hash(&mut hasher);
    Some(format!("{:016x}", hasher.finish()))
}

/// Stats a fixed set of administrative files and asks whether each locked pid still runs, so an
/// ended session moves the stamp even though no file did.
pub(super) fn repository_stamp(common: &Path) -> String {
    let mut hasher = DefaultHasher::new();
    for name in REPOSITORY_FILES {
        modified(&common.join(name)).hash(&mut hasher);
    }
    for branch in base_branches(common) {
        modified(&common.join("refs").join("heads").join(&branch)).hash(&mut hasher);
        modified(&common.join("refs/remotes/origin").join(&branch)).hash(&mut hasher);
    }
    for id in worktree_ids(common) {
        id.hash(&mut hasher);
        let admin = common.join("worktrees").join(&id);
        for name in PER_WORKTREE_FILES {
            modified(&admin.join(name)).hash(&mut hasher);
        }
        read_admin_file(&admin.join("locked"))
            .and_then(|reason| parse_lock_reason(&reason))
            .map(|reason| process_start(reason.pid))
            .hash(&mut hasher);
    }
    format!("{:016x}", hasher.finish())
}

fn worktree_ids(common: &Path) -> Vec<std::ffi::OsString> {
    let mut ids: Vec<_> = std::fs::read_dir(common.join("worktrees"))
        .map_or_default(|entries| entries.flatten().map(|entry| entry.file_name()).collect());
    ids.sort();
    ids
}

fn base_branches(common: &Path) -> Vec<String> {
    let remote_head = read_admin_file(&common.join("refs/remotes/origin/HEAD"))
        .and_then(|text| {
            text.trim()
                .strip_prefix(REMOTE_HEAD_PREFIX)
                .map(str::to_string)
        })
        .filter(|name| !name.split('/').any(|part| part.is_empty() || part == ".."));
    remote_head
        .into_iter()
        .chain(crate::git::BASE_CANDIDATES.iter().map(ToString::to_string))
        .collect()
}

pub(crate) fn modified(path: &Path) -> Option<SystemTime> {
    std::fs::symlink_metadata(path)
        .and_then(|meta| meta.modified())
        .ok()
}

/// The Git folder of the checkout at `root` alone, where its `HEAD` and the log of it lie: the
/// common directory in the main checkout, and a linked worktree's own record.
pub(crate) fn checkout_dir(root: &Path) -> Option<PathBuf> {
    let common = common_dir(root)?;
    let Some(pointer) = read_admin_file(&root.join(".git")) else {
        return Some(common);
    };
    let record = root.join(pointer.trim().strip_prefix("gitdir:")?.trim());
    crate::verbatim::canonicalize(record).ok()
}

/// `.git` is the common directory in the main checkout; in a linked worktree it is a file naming
/// that worktree's record, whose `commondir` leads back.
pub(crate) fn common_dir(root: &Path) -> Option<PathBuf> {
    let dot_git = root.join(".git");
    let meta = std::fs::symlink_metadata(&dot_git).ok()?;
    if meta.is_dir() {
        return is_git_directory(&dot_git).then_some(dot_git);
    }
    let pointer = read_admin_file(&dot_git)?;
    let record = root.join(pointer.trim().strip_prefix("gitdir:")?.trim());
    let common = read_admin_file(&record.join("commondir"))?;
    let common = crate::verbatim::canonicalize(record.join(common.trim())).ok()?;
    is_git_directory(&common).then_some(common)
}

/// Git's own test for a repository folder: a `HEAD` file beside `objects` and `refs`. A folder
/// that fails it is no repository, and Git run inside would climb to an enclosing one.
fn is_git_directory(dir: &Path) -> bool {
    let is = |name: &str, dir_expected: bool| {
        std::fs::symlink_metadata(dir.join(name)).is_ok_and(|meta| {
            if dir_expected {
                meta.is_dir()
            } else {
                meta.is_file()
            }
        })
    };
    is("HEAD", false) && is("objects", true) && is("refs", true)
}
