//! What a fix conversation may touch without a card (decision ba95a928): the folders of one fix,
//! its worktree and the check worktree beside it, found again through `fix_worktree::located` on
//! every question. A fix discarded or moved has no folders, so nothing passes for it any more.

use std::path::{Component, Path, PathBuf};

use super::permission_verdict::{ordinary_name, resolve_for_comparison, secret_word_in_file_name};
use crate::workarounds::fix_worktree::{FixStarts, WORKTREE_GONE, check_worktree, located};

/// A session started for one fix: what finds its folders again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FixSession {
    pub(crate) fix_id: String,
    /// `fix_worktree::fixes_root`, canonical.
    pub(crate) fixes_root: PathBuf,
    /// The search path the agent was started with, so a command finds the same programs.
    pub(crate) path_env: String,
}

/// Everything of one fix a sandboxed command may write, all canonical.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FixPlaces {
    /// The fix worktree first, then its check worktree when one stands.
    pub(crate) folders: Vec<PathBuf>,
    /// Each folder's own Git administrative folder (`<repo>/.git/worktrees/<name>`): its index,
    /// `HEAD` and logs. Nothing else of the repository's `.git` but `objects` and the fix branch.
    pub(crate) admin_folders: Vec<PathBuf>,
    /// The repository's `.git`, shared by every worktree.
    pub(crate) common_folder: PathBuf,
    /// `atlas/fix-…`, the one branch a commit may move.
    pub(crate) branch: String,
    /// Where the fix's commands keep their temporary folders: `<fix group>/.atlas-tmp-<leaf>`,
    /// beside the worktree and outside Git, so a test's scratch files are no change of the fix.
    pub(crate) temp_parent: PathBuf,
    /// The checked-out folder the fix was made from.
    pub(crate) checkout: PathBuf,
}

impl FixSession {
    pub(crate) fn roots(&self, starts: &FixStarts) -> Result<Vec<PathBuf>, String> {
        Ok(self.places(starts)?.folders)
    }

    pub(crate) fn places(&self, starts: &FixStarts) -> Result<FixPlaces, String> {
        let gone = || WORKTREE_GONE.to_string();
        let fix = located(starts, &self.fixes_root, &self.fix_id)?;
        let worktree = std::fs::canonicalize(&fix.worktree).map_err(|_| gone())?;
        let mut folders = vec![worktree.clone()];
        if let Some(base) = check_worktree(&fix)? {
            folders.push(std::fs::canonicalize(base).map_err(|_| gone())?);
        }
        let admin_folders = folders
            .iter()
            .map(|folder| admin_folder(folder))
            .collect::<Option<Vec<PathBuf>>>()
            .ok_or_else(gone)?;
        let checkout = std::fs::canonicalize(&fix.repo_root).map_err(|_| gone())?;
        let common_folder = std::fs::canonicalize(checkout.join(".git")).map_err(|_| gone())?;
        // Every administrative folder must be one of this repository's worktrees.
        let ours = |admin: &PathBuf| admin.parent() == Some(&common_folder.join("worktrees"));
        if !admin_folders.iter().all(ours) {
            return Err(gone());
        }
        let group = worktree.parent().ok_or_else(gone)?;
        let leaf = worktree.file_name().ok_or_else(gone)?.to_string_lossy();
        Ok(FixPlaces {
            temp_parent: group.join(format!(".atlas-tmp-{leaf}")),
            folders,
            admin_folders,
            common_folder,
            branch: fix.branch,
            checkout,
        })
    }
}

/// The folder a fix conversation starts in: `cwd` must be one of the fix's own folders, made from
/// a checkout the person granted. The vault rules' grant check does not apply: Atlas made these.
pub(crate) fn fix_session_folder(
    fix: &FixSession,
    starts: &FixStarts,
    cwd: &str,
) -> Result<PathBuf, String> {
    let places = fix.places(starts)?;
    let folder = std::fs::canonicalize(cwd).map_err(|err| format!("cwd-unreadable:{err}"))?;
    if !places.folders.contains(&folder) {
        return Err("fix-cwd-outside".to_string());
    }
    let granted = crate::vault::grants::is_source_granted(&places.checkout)
        || crate::vault::grants::is_vault_granted(&places.checkout);
    if !granted {
        return Err("fix-checkout-not-granted".to_string());
    }
    Ok(folder)
}

/// The canonical folder a worktree's `.git` file points at.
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
