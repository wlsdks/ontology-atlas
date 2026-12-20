//! What a fix conversation may touch without a card (decision ba95a928): the folders of one fix,
//! its worktree and the check worktree beside it, found again through `fix_worktree::located` on
//! every question. A fix discarded or moved has no folders, so nothing passes for it any more.

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use fix_sandbox::{Hidden, Places, Scope, folder_id};

use super::permission_verdict::{ordinary_name, resolve_for_comparison, secret_word_in_file_name};
use crate::workarounds::fix_worktree::{
    FixStarts, WORKTREE_GONE, check_worktree, common_dir, located, temp_parent_of, verified_admin,
};

/// A session started for one fix: what finds its folders again.
#[derive(Debug, Clone)]
pub(crate) struct FixSession {
    pub(crate) fix_id: String,
    /// `fix_worktree::fixes_root`, canonical.
    pub(crate) fixes_root: PathBuf,
    /// The search path the agent was started with, so a command finds the same programs.
    pub(crate) path_env: String,
    /// Set when the fix is discarded or removed, shared by every copy of the session: it keeps no
    /// folder even if a new fix is started under the same name.
    pub(crate) ended: Arc<AtomicBool>,
}

/// One fix's sandbox places and the checked-out folder it was made from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FixPlaces {
    pub(crate) sandbox: Places,
    pub(crate) checkout: PathBuf,
}

impl FixSession {
    pub(crate) fn roots(&self, starts: &FixStarts) -> Result<Vec<PathBuf>, String> {
        Ok(self.places(starts)?.sandbox.folders)
    }

    /// What the sandbox needs for this fix's commands: its places, the credentials and Atlas data
    /// it hides (`home`'s and the app data folder above `fixes_root`) and the agent's search path.
    pub(crate) fn scope(&self, starts: &FixStarts, home: Option<&Path>) -> Result<Scope, String> {
        Ok(Scope {
            places: self.places(starts)?.sandbox,
            hidden: Hidden {
                home: home.map(Path::to_path_buf),
                app_data: self
                    .fixes_root
                    .parent()
                    .unwrap_or(&self.fixes_root)
                    .to_path_buf(),
            },
            path: self.path_env.clone(),
        })
    }

    pub(crate) fn places(&self, starts: &FixStarts) -> Result<FixPlaces, String> {
        let gone = || WORKTREE_GONE.to_string();
        if self.ended.load(Ordering::Relaxed) {
            return Err(gone());
        }
        let fix = located(starts, &self.fixes_root, &self.fix_id)?;
        // sandbox-residue: the checkout and the fix's worktrees as Atlas made them, resolved only
        //   to compare.
        let checkout = std::fs::canonicalize(&fix.repo_root).map_err(|_| gone())?;
        let common_folder = common_dir(&checkout)?;
        let worktree = std::fs::canonicalize(&fix.worktree).map_err(|_| gone())?;
        // Each folder's administrative folder comes from the repository's own records; a check
        // worktree whose `.git` file leads elsewhere is left out rather than trusted.
        let mut folders = vec![worktree.clone()];
        let temp_parent = temp_parent_of(&worktree);
        let mut admin_folders =
            vec![verified_admin(&common_folder, &worktree, &temp_parent).ok_or_else(gone)?];
        if let Some(base) = check_worktree(&fix)? {
            let base = std::fs::canonicalize(base).map_err(|_| gone())?;
            if let Some(admin) = verified_admin(&common_folder, &base, &temp_parent) {
                folders.push(base);
                admin_folders.push(admin);
            }
        }
        Ok(FixPlaces {
            sandbox: Places {
                temp_parent: temp_parent_of(&worktree),
                worktree_id: folder_id(&worktree),
                folders,
                admin_folders,
                common_folder,
                branch: fix.branch,
            },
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
    // sandbox-residue: resolved only to compare with the fix's folders; the command then runs
    //   inside the sandbox.
    let folder = std::fs::canonicalize(cwd).map_err(|err| format!("cwd-unreadable:{err}"))?;
    if !places.sandbox.folders.contains(&folder) {
        return Err("fix-cwd-outside".to_string());
    }
    let granted = crate::vault::grants::is_source_granted(&places.checkout)
        || crate::vault::grants::is_vault_granted(&places.checkout);
    if !granted {
        return Err("fix-checkout-not-granted".to_string());
    }
    Ok(folder)
}

/// A name agent programs or Git read as settings, instructions or hooks, in any letter case.
fn is_agent_config(name: &str) -> bool {
    let lower = name.to_lowercase();
    fix_sandbox::AGENT_CONFIG_NAMES.contains(&lower.as_str())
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
        // Agent and Git settings decide what the next agent or commit runs: each edit asks.
        names
            .iter()
            .all(|name| ordinary_name(name) && !is_agent_config(name))
            && names
                .last()
                .is_none_or(|file| !secret_word_in_file_name(file))
    })
}

pub(crate) mod tool_server;

#[cfg(test)]
pub(crate) mod fixture;
#[cfg(test)]
mod tests;
