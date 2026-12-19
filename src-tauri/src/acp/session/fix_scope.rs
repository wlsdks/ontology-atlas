//! What a fix conversation may touch without a card (decision ba95a928): the folders of one fix,
//! its worktree and the detached base worktree beside it, found again from Git's own files on
//! every question. A fix discarded or moved has no folders, so nothing passes for it any more.
//!
//! A fix lives at `<app data>/fix-worktrees/<repo>-<hash>/<leaf>` on the branch `atlas/<leaf>`;
//! its check runs in `<leaf>-base` beside it. Only a linked worktree whose own `HEAD` names that
//! branch counts, so the folder where the person works is never a root.

use std::path::{Component, Path, PathBuf};

use super::permission_verdict::{ordinary_name, resolve_for_comparison, secret_word_in_file_name};

const FIX_BRANCH_PREFIX: &str = "atlas/fix-";
const FIX_FOLDER: &str = "fix-worktrees";
const BASE_SUFFIX: &str = "-base";

/// A session started for one fix: what finds its folders again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FixSession {
    pub(crate) fix_id: String,
    /// The app's data folder; fixes are looked for only below it.
    pub(crate) app_data: PathBuf,
    /// The search path the agent was started with, so a command finds the same programs.
    pub(crate) path_env: String,
}

impl FixSession {
    pub(crate) fn roots(&self) -> Result<Vec<PathBuf>, String> {
        fix_roots(&self.app_data, &self.fix_id)
    }
}

/// The canonical folders of fix `fix_id`: its worktree first, then its base worktree when one
/// stands. `worktree-gone` when no folder of the fix is where Atlas put it.
pub(crate) fn fix_roots(app_data: &Path, fix_id: &str) -> Result<Vec<PathBuf>, String> {
    let leaf = fix_leaf(fix_id).ok_or("fix-id-rejected")?;
    let fixes = std::fs::canonicalize(app_data.join(FIX_FOLDER)).map_err(|_| "worktree-gone")?;
    let mut found = Vec::new();
    for entry in std::fs::read_dir(&fixes).map_err(|_| "worktree-gone")? {
        let Ok(entry) = entry else { continue };
        let candidate = entry.path().join(leaf);
        if let Some(worktree) = linked_worktree(&candidate, |head| {
            head == format!("ref: refs/heads/{fix_id}")
        }) {
            found.push((entry.path(), worktree));
        }
    }
    let [(repo_folder, worktree)] = found.as_slice() else {
        return Err("worktree-gone".to_string());
    };
    if !worktree.starts_with(&fixes) {
        return Err("worktree-gone".to_string());
    }
    let mut roots = vec![worktree.clone()];
    // A base is a detached checkout of the same repository, never another branch.
    let base = repo_folder.join(format!("{leaf}{BASE_SUFFIX}"));
    if let Some(base) = linked_worktree(&base, |head| !head.starts_with("ref:"))
        && base.starts_with(&fixes)
        && same_repository(worktree, &base)
    {
        roots.push(base);
    }
    Ok(roots)
}

/// The folder a fix conversation starts in: `cwd` must be one of the fix's own folders, made from
/// a checkout the person granted. The vault rules' grant check does not apply: Atlas made these.
pub(crate) fn fix_session_folder(fix: &FixSession, cwd: &str) -> Result<PathBuf, String> {
    let roots = fix.roots()?;
    let folder = std::fs::canonicalize(cwd).map_err(|err| format!("cwd-unreadable:{err}"))?;
    if !roots.contains(&folder) {
        return Err("fix-cwd-outside".to_string());
    }
    let checkout = roots
        .first()
        .and_then(|worktree| checkout_folder(worktree))
        .ok_or("worktree-gone")?;
    let granted = crate::vault::grants::is_source_granted(&checkout)
        || crate::vault::grants::is_vault_granted(&checkout);
    if !granted {
        return Err("fix-checkout-not-granted".to_string());
    }
    Ok(folder)
}

/// The checked-out folder a fix worktree was made from: the parent of the repository's `.git`.
pub(crate) fn checkout_folder(worktree: &Path) -> Option<PathBuf> {
    let common = admin_folder(worktree)?.parent()?.parent()?.to_path_buf();
    (common.file_name()? == ".git").then(|| common.parent().map(Path::to_path_buf))?
}

/// `atlas/fix-<words>` with plain words only: the leaf is used as a folder name.
fn fix_leaf(fix_id: &str) -> Option<&str> {
    let rest = fix_id.strip_prefix(FIX_BRANCH_PREFIX)?;
    let plain = !rest.is_empty()
        && rest
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        && !rest.contains("..");
    plain.then(|| fix_id.strip_prefix("atlas/").unwrap_or(fix_id))
}

/// The canonical folder when `folder` is a real directory (not a link) holding a `.git` file that
/// points at a linked worktree's admin folder whose `HEAD` passes `head_fits`.
fn linked_worktree(folder: &Path, head_fits: impl Fn(&str) -> bool) -> Option<PathBuf> {
    let meta = std::fs::symlink_metadata(folder).ok()?;
    if !meta.is_dir() {
        return None;
    }
    let admin = admin_folder(folder)?;
    // `<repo>/.git/worktrees/<name>`: a main checkout's `.git` is a folder, never this.
    if admin.parent()?.file_name()? != "worktrees" {
        return None;
    }
    let head = std::fs::read_to_string(admin.join("HEAD")).ok()?;
    head_fits(head.trim()).then(|| std::fs::canonicalize(folder).ok())?
}

fn admin_folder(worktree: &Path) -> Option<PathBuf> {
    let dot_git = worktree.join(".git");
    if !std::fs::symlink_metadata(&dot_git).ok()?.is_file() {
        return None;
    }
    let text = std::fs::read_to_string(&dot_git).ok()?;
    let pointed = PathBuf::from(text.trim().strip_prefix("gitdir:")?.trim());
    let pointed = if pointed.is_absolute() {
        pointed
    } else {
        worktree.join(pointed)
    };
    std::fs::canonicalize(pointed).ok()
}

fn same_repository(left: &Path, right: &Path) -> bool {
    let common = |folder: &Path| Some(admin_folder(folder)?.parent()?.parent()?.to_path_buf());
    matches!((common(left), common(right)), (Some(a), Some(b)) if a == b)
}

/// Whether the absolute `file_path` lies inside one of `roots` once links resolve, below no
/// `.git` entry and with no secret-looking name: the one place a fix's edits apply unasked.
pub(crate) fn inside_fix_roots(roots: &[PathBuf], file_path: Option<&str>) -> bool {
    let Some(text) = file_path else {
        return false;
    };
    if text != text.trim()
        || text
            .chars()
            .any(super::permission_verdict::is_hidden_or_control)
    {
        return false;
    }
    let raw = Path::new(text);
    if !raw.is_absolute() || raw.components().any(|part| part == Component::ParentDir) {
        return false;
    }
    let resolved = resolve_for_comparison(raw);
    roots.iter().any(|root| {
        let Ok(below) = resolved.strip_prefix(root) else {
            return false;
        };
        let names: Option<Vec<&str>> = below
            .components()
            .map(|part| match part {
                Component::Normal(name) => name.to_str(),
                _ => None,
            })
            .collect();
        let Some(names) = names else { return false };
        // The worktree's `.git` file says which repository it belongs to; rewriting it moves the fix.
        names.iter().all(|name| ordinary_name(name))
            && names
                .last()
                .is_none_or(|file| !secret_word_in_file_name(file))
    })
}

/// The canonical working folder of a command when it lies inside one of `roots`; `None` means the
/// command asks. A missing `cwd` is the fix worktree itself.
pub(crate) fn command_folder(roots: &[PathBuf], cwd: Option<&str>) -> Option<PathBuf> {
    let Some(text) = cwd else {
        return roots.first().cloned();
    };
    let raw = Path::new(text);
    if !raw.is_absolute() {
        return None;
    }
    let canonical = std::fs::canonicalize(raw).ok()?;
    (canonical.is_dir() && roots.iter().any(|root| canonical.starts_with(root)))
        .then_some(canonical)
}

#[cfg(test)]
pub(crate) mod fixture;
#[cfg(test)]
mod tests;
