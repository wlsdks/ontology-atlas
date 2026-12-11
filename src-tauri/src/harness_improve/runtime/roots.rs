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

/// The repository's common Git folder: `<root>/.git` itself, or, when the root is a worktree,
/// the folder its record's `commondir` names.
fn common_dir(fs: &dyn ConfigFs, root: &Path) -> Option<PathBuf> {
    let dot_git = root.join(".git");
    match fs.metadata(&dot_git).ok()?.kind {
        EntryKind::Dir => Some(dot_git),
        EntryKind::File => {
            let admin = gitdir_line(fs, &dot_git)?;
            match record(fs, &admin.join("commondir")) {
                Some(common) => Some(against(&admin, &common)),
                None => Some(admin.parent()?.parent()?.to_path_buf()),
            }
        }
        EntryKind::Link | EntryKind::Other => None,
    }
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
    let Some(common) = common_dir(fs, root) else {
        return roots;
    };
    if common.file_name().is_some_and(|name| name == ".git") {
        if let Some(main) = common
            .parent()
            .and_then(|main| std::fs::canonicalize(main).ok())
        {
            add(&mut roots, main);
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
