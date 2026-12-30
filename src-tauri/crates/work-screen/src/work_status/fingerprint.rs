use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};

use agents_at_work::agent_processes::AgentProcess;
use agents_at_work::agent_roll::Agents;
use agents_at_work::lock::{parse_lock_reason, process_start};
use git_calls::worktree_places::{common_dir, modified, read_admin_file};

/// Files whose modified time moves when a worktree commits, switches branch, or is locked.
const PER_WORKTREE_FILES: &[&str] = &["HEAD", "locked", "logs/HEAD", REFTABLE];
const REPOSITORY_FILES: &[&str] = &[
    "HEAD",
    "config",
    "logs/HEAD",
    "packed-refs",
    REFTABLE,
    "worktrees",
];
/// What every move of a reference writes in a repository that keeps them in this format.
const REFTABLE: &str = "reftable/tables.list";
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
        folders.extend(folder.map(|folder| {
            confined_files::verbatim::canonicalize(folder).unwrap_or_else(|_| folder.into())
        }));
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
        .chain(
            git_calls::base_line::BASE_CANDIDATES
                .iter()
                .map(ToString::to_string),
        )
        .collect()
}
