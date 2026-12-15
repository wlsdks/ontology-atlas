//! The working folders one repository's sessions can start in: the granted folder, its main
//! checkout and every worktree Git records for it, read from Git's own files without running Git.
//! Claude Code names a session's folder after its working folder, so a worktree outside the
//! checkout writes to a folder the checkout's own name never matches.

use super::super::contract::{ConfigFs, EntryKind};
use std::io::Read;
use std::path::{Path, PathBuf};

/// Worktree records read per check, in name order. Records past it are not read: a session that
/// started only in one of those worktrees is not counted until the list shrinks.
pub(crate) const WORKTREE_MAX: usize = 256;

/// Git's records here hold one path; anything longer is not one.
const RECORD_MAX_BYTES: u64 = 4096;

/// A small Git record's text, opened without following a final link.
fn record(fs: &dyn ConfigFs, path: &Path) -> Option<String> {
    let reader = fs.open_read(path).ok()?;
    let mut text = String::new();
    reader
        .take(RECORD_MAX_BYTES + 1)
        .read_to_string(&mut text)
        .ok()?;
    let text = text.trim();
    (text.len() as u64 <= RECORD_MAX_BYTES && !text.is_empty()).then(|| text.to_string())
}

/// `path` as written, against `base` when Git wrote it relative.
fn against(base: &Path, path: &str) -> PathBuf {
    let path = Path::new(path);
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        base.join(path)
    }
}

/// Where a `.git` file's `gitdir:` line leads.
fn gitdir_line(fs: &dyn ConfigFs, dot_git: &Path) -> Option<PathBuf> {
    let text = record(fs, dot_git)?;
    let target = text.strip_prefix("gitdir:")?.trim();
    Some(against(dot_git.parent()?, target))
}

/// The repository's common Git folder, canonical, and whether the root is a linked worktree of
/// it. A `.git` folder is its own. A `.git` file leads to an admin folder: without `commondir`
/// that folder is the common one, as Git reads it (a submodule's `.git/modules/<name>`); with
/// `commondir` the root is a linked worktree only when the admin folder sits in that folder's
/// `worktrees/` and its `gitdir` names the root back, so a planted record widens nothing.
/// Harness › Checks finds its push-times record here too (`harness_scopes::push_times`).
pub(crate) fn common_dir(fs: &dyn ConfigFs, root: &Path) -> Option<(PathBuf, bool)> {
    let dot_git = root.join(".git");
    match fs.metadata(&dot_git).ok()?.kind {
        EntryKind::Dir => Some((std::fs::canonicalize(dot_git).ok()?, false)),
        EntryKind::File => {
            let admin = std::fs::canonicalize(gitdir_line(fs, &dot_git)?).ok()?;
            let Some(common) = record(fs, &admin.join("commondir")) else {
                // Another checkout's own `.git` folder is not this folder's to share.
                return (!is_checkout_git(fs, &admin)).then_some((admin, false));
            };
            let common = std::fs::canonicalize(against(&admin, &common)).ok()?;
            let root = std::fs::canonicalize(root).ok()?;
            let listed = admin.parent() == Some(common.join("worktrees").as_path())
                && listed_worktree(fs, &admin).is_some_and(|worktree| worktree == root);
            listed.then_some((common, true))
        }
        EntryKind::Link | EntryKind::Other => None,
    }
}

/// Whether canonical `common` is the `.git` folder of the folder above it: a real folder there,
/// not a link or a file, whose own canonical path is `common`.
fn is_checkout_git(fs: &dyn ConfigFs, common: &Path) -> bool {
    let Some(parent) = common.parent() else {
        return false;
    };
    let dot_git = parent.join(".git");
    fs.metadata(&dot_git)
        .is_ok_and(|meta| meta.kind == EntryKind::Dir)
        && std::fs::canonicalize(&dot_git).is_ok_and(|real| real == common)
}

/// The worktree a record names, when it exists and its own `.git` file names that record back,
/// so a stray record cannot widen the boundary to an unrelated folder.
fn listed_worktree(fs: &dyn ConfigFs, admin: &Path) -> Option<PathBuf> {
    let dot_git = against(admin, &record(fs, &admin.join("gitdir"))?);
    let worktree = std::fs::canonicalize(dot_git.parent()?).ok()?;
    let back = gitdir_line(fs, &worktree.join(".git"))?;
    (std::fs::canonicalize(back).ok()? == std::fs::canonicalize(admin).ok()?).then_some(worktree)
}

/// The granted folder first, then its main checkout and each listed worktree, canonical and
/// without repeats. A record whose worktree is gone or does not point back is skipped; a folder
/// with no Git record leaves the granted folder alone.
pub(crate) fn repo_roots(fs: &dyn ConfigFs, root: &Path) -> Vec<PathBuf> {
    let mut roots = vec![root.to_path_buf()];
    if let Ok(canonical) = std::fs::canonicalize(root) {
        add(&mut roots, canonical);
    }
    let Some((common, linked)) = common_dir(fs, root) else {
        return roots;
    };
    // The main checkout joins only from a linked worktree it lists, and only when its `.git` is
    // a real folder that is this common folder.
    if linked && is_checkout_git(fs, &common) {
        if let Some(main) = common.parent() {
            add(&mut roots, main.to_path_buf());
        }
    }
    let records = common.join("worktrees");
    let Ok(entries) = fs.read_dir(&records) else {
        return roots;
    };
    for entry in entries
        .into_iter()
        .filter(|entry| entry.kind == EntryKind::Dir)
        .take(WORKTREE_MAX)
    {
        if let Some(worktree) = listed_worktree(fs, &records.join(&entry.name)) {
            add(&mut roots, worktree);
        }
    }
    roots
}

fn add(roots: &mut Vec<PathBuf>, path: PathBuf) {
    if !roots.contains(&path) {
        roots.push(path);
    }
}
