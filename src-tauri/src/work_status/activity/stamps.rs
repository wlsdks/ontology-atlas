//! What tells, by stats alone, that something Git reads has moved. A stamp is a hash of when files
//! were last written and how long they are: equal stamps mean that nobody wrote to them, whoever
//! that would have been.

use std::collections::BTreeMap;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use super::uncommitted;
use super::{MAIN_ID, is_admin_id, join_git_path, main_folder, resolve};
use crate::work_status::fingerprint::common_dir;
use crate::work_status::git_read::read_admin_file;
use crate::work_status::worktrees::is_plain_ref_name;

/// The files that move when a worktree commits, switches branch or stages a change.
const CHECKOUT_FILES: &[&str] = &["HEAD", "index", "logs/HEAD"];
/// What an unfinished merge, pick, revert or rebase and a Git at work leave beside them.
const UNFINISHED: &[&str] = &[
    "index.lock",
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
];
/// The refs Git keeps together instead of in a file each, in either of its two formats.
const REFS_TOGETHER: &[&str] = &["packed-refs", "reftable/tables.list"];
/// Remotes whose tracking ref of the worktree's branch is stat'd.
const REMOTES_STATTED: usize = 16;

/// The base branch the page names, unless it could be read as an option or a path.
pub(super) fn named_base(base_branch: Option<&str>) -> Option<&str> {
    base_branch.filter(|branch| is_plain_ref_name(branch) && !branch.starts_with('-'))
}

/// One stamp per worktree, by its administrative id (`main` for the main checkout), so the page
/// knows which worktree's activity to read again: it moves with a commit, a switch and a staged
/// change, and with the refs the counts are measured against, as a push or a fetch leaves them.
pub(in crate::work_status) fn activity_stamps(
    root: &Path,
    base_branch: Option<&str>,
) -> Option<BTreeMap<String, String>> {
    let base_branch = named_base(base_branch);
    stamps_by(root, |admin| activity_stamp(admin, base_branch))
}

/// As `activity_stamps`, for a reader that no ref concerns.
pub(in crate::work_status) fn checkout_stamps(root: &Path) -> Option<BTreeMap<String, String>> {
    stamps_by(root, |admin| {
        written(CHECKOUT_FILES.iter().map(|name| admin.join(name)))
    })
}

/// As `activity_stamps` for one worktree, moving also when another Git takes or leaves the index
/// and when a merge or a rebase stops.
pub(in crate::work_status) fn stamp_with_unfinished(root: &Path, id: &str) -> Option<String> {
    let (admin, _) = resolve(root, id)?;
    let unfinished = written(UNFINISHED.iter().map(|name| admin.join(name)));
    Some(activity_stamp(&admin, None) + &unfinished)
}

fn stamps_by(root: &Path, stamp: impl Fn(&Path) -> String) -> Option<BTreeMap<String, String>> {
    uncommitted::keep();
    let common = common_dir(root)?;
    let mut stamps = BTreeMap::new();
    if main_folder(&common).is_some() {
        stamps.insert(MAIN_ID.to_string(), stamp(&common));
    }
    let entries = std::fs::read_dir(common.join("worktrees")).ok();
    for entry in entries.into_iter().flatten().flatten() {
        let id = entry.file_name().to_string_lossy().into_owned();
        if is_admin_id(&id) {
            stamps.insert(id, stamp(&entry.path()));
        }
    }
    Some(stamps)
}

/// `FETCH_HEAD` is left out: a fetch that brings nothing writes it too, and an editor that fetches
/// every few minutes would have every worktree read each time.
pub(super) fn activity_stamp(admin: &Path, base_branch: Option<&str>) -> String {
    let checkout = CHECKOUT_FILES.iter().map(|name| admin.join(name));
    written(checkout.chain(measured_against(admin, base_branch)))
}

/// What moves when the worktree commits or switches branch, the base moves, a fetch lands or the
/// branch is pushed.
pub(super) fn commit_stamp(admin: &Path, base_branch: Option<&str>) -> u64 {
    let mut hasher = DefaultHasher::new();
    base_branch.hash(&mut hasher);
    checked_out(admin).hash(&mut hasher);
    for path in [
        admin.join("HEAD"),
        admin.join("logs/HEAD"),
        common_dir_of(admin).join("FETCH_HEAD"),
    ] {
        stat_into(&mut hasher, &path);
    }
    for path in measured_against(admin, base_branch) {
        stat_into(&mut hasher, &path);
    }
    hasher.finish()
}

/// What moves when the base is measured at another reference: its two refs, and the config that says
/// which remote it follows.
pub(super) fn base_stamp(common: &Path, branch: &str) -> u64 {
    let mut hasher = DefaultHasher::new();
    for path in base_refs(common, branch).chain([common.join("config")]) {
        stat_into(&mut hasher, &path);
    }
    hasher.finish()
}

fn base_refs(common: &Path, branch: &str) -> impl Iterator<Item = PathBuf> {
    let together = REFS_TOGETHER.iter().map(|name| common.join(name));
    ["refs/heads", "refs/remotes/origin"]
        .map(|place| join_git_path(&common.join(place), branch))
        .into_iter()
        .chain(together)
}

/// The refs a worktree's counts are measured against: the base's local and `origin` ones, and each
/// remote's tracking ref of the branch checked out.
fn measured_against(admin: &Path, base_branch: Option<&str>) -> Vec<PathBuf> {
    let common = common_dir_of(admin);
    let mut refs: Vec<PathBuf> = match base_branch {
        Some(branch) => base_refs(&common, branch).collect(),
        None => REFS_TOGETHER.iter().map(|name| common.join(name)).collect(),
    };
    if let Some(branch) = checked_out(admin) {
        let remotes = std::fs::read_dir(common.join("refs/remotes")).ok();
        let mut tracking: Vec<PathBuf> = remotes
            .into_iter()
            .flatten()
            .flatten()
            .take(REMOTES_STATTED)
            .map(|remote| join_git_path(&remote.path(), &branch))
            .collect();
        tracking.sort();
        refs.extend(tracking);
    }
    refs
}

/// The branch `HEAD` is attached to.
fn checked_out(admin: &Path) -> Option<String> {
    let head = read_admin_file(&admin.join("HEAD"))?;
    let branch = head.trim().strip_prefix("ref: refs/heads/")?;
    Some(branch.to_string())
}

fn written(paths: impl IntoIterator<Item = PathBuf>) -> String {
    let mut hasher = DefaultHasher::new();
    for path in paths {
        stat_into(&mut hasher, &path);
    }
    format!("{:016x}", hasher.finish())
}

/// A file's modified time and length, or their absence, into the stamp.
fn stat_into(hasher: &mut DefaultHasher, path: &Path) {
    let meta = std::fs::symlink_metadata(path).ok();
    meta.as_ref()
        .and_then(|meta| meta.modified().ok())
        .and_then(|time| time.duration_since(SystemTime::UNIX_EPOCH).ok())
        .hash(hasher);
    meta.map(|meta| meta.len()).hash(hasher);
}

/// A linked worktree's record lies in `<common>/worktrees/<id>`; the main checkout's is the
/// common folder itself.
pub(super) fn common_dir_of(admin: &Path) -> PathBuf {
    let parent = admin.parent();
    if parent
        .and_then(Path::file_name)
        .is_some_and(|name| name == "worktrees")
        && admin.join("gitdir").exists()
        && let Some(common) = parent.and_then(Path::parent)
    {
        return common.to_path_buf();
    }
    admin.to_path_buf()
}
