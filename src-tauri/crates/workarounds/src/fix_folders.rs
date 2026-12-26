//! The folders of a fix as an agent started in it is held to them: the fix's worktree and the check
//! worktree beside it, found again through `fix_worktree::located` on every question (decision
//! ba95a928, its edit half): a fix discarded or moved has no folders, so nothing passes for it any
//! more.

use std::path::{Component, Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};

use crate::CommandsHere;
use crate::fix_worktree::{
    FixStarts, WORKTREE_GONE, check_worktree, common_dir, fixes_root, located, verified_admin,
};

use names::{
    comparable_name, is_hidden_or_control, may_reach_another_computer, ordinary_name,
    resolve_for_comparison, secret_word_in_file_name,
};

pub mod names;

/// Names inside a fix folder whose files an agent program or Git reads as instructions, settings
/// or hooks: an edit to them always asks.
const AGENT_CONFIG_NAMES: &[&str] = &[
    ".git",
    ".claude",
    ".codex",
    ".agents",
    ".cursor",
    ".gemini",
    ".mcp.json",
];

/// One fix's folders and the checked-out folder it was made from, spelled as every session's paths
/// are (`confined_files::verbatim::canonicalize`): the edit check resolves an agent's path that way
/// (`resolve_for_comparison`), and a vault session's folder is that way (`granted-vault`'s `GrantedVault`). On
/// Windows that is `\\?\D:\…`, which `Path` never compares equal to the plain `D:\…` the fix
/// worktree code hands Git, so the plain spelling stops at this seam. Grants keep the plain spelling
/// and match a path in either (`grants::comparable`), so the check of the checkout's takes it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FixPlaces {
    /// The fix worktree first, then its check worktree when one stands.
    pub folders: Vec<PathBuf>,
    pub checkout: PathBuf,
}

impl FixPlaces {
    /// `fixes_root` is `fix_worktree::fixes_root`, canonical.
    pub fn of(starts: &FixStarts, fixes_root: &Path, fix_id: &str) -> Result<Self, String> {
        let gone = || WORKTREE_GONE.to_string();
        let fix = located(starts, fixes_root, fix_id)?;
        let checkout =
            confined_files::verbatim::canonicalize(&fix.repo_root).map_err(|_| gone())?;
        let worktree = confined_files::verbatim::canonicalize(&fix.worktree).map_err(|_| gone())?;
        // A check worktree whose `.git` file leads elsewhere is left out rather than trusted.
        let common = common_dir(&checkout)?;
        let mut folders = vec![worktree];
        if let Some(base) = check_worktree(&fix)? {
            let base = confined_files::verbatim::canonicalize(base).map_err(|_| gone())?;
            if verified_admin(&common, &base).is_some() {
                folders.push(base);
            }
        }
        Ok(Self { folders, checkout })
    }

    /// The folder an agent of the fix starts in: `cwd` must be one of the fix's own folders, made from
    /// a checkout the person granted, as `is_granted` says of it. The vault rules' grant check does not
    /// apply: Atlas made these. Spelled as these places are, as a vault session's folder.
    pub fn folder_to_start_in(
        &self,
        cwd: &str,
        is_granted: impl Fn(&Path) -> bool,
    ) -> Result<PathBuf, String> {
        let folder = confined_files::verbatim::canonicalize(cwd)
            .map_err(|err| format!("cwd-unreadable:{err}"))?;
        if !self.folders.contains(&folder) {
            return Err("fix-cwd-outside".to_string());
        }
        if !is_granted(&self.checkout) {
            return Err("fix-checkout-not-granted".to_string());
        }
        Ok(folder)
    }

    /// Git's folders of the fix and of the repository.
    pub fn git_folders(&self) -> Result<Vec<PathBuf>, String> {
        let own = self.folders.iter().map(|folder| folder.join(".git"));
        Ok(own.chain([common_dir(&self.checkout)?]).collect())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoFolderOfFix {
    Gone,
    /// The fix does not have the folder, or the person took back what it was made from.
    NotItsFolder,
}

/// Where an agent of a fix starts, and how its commands run there.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlaceOfFix {
    pub folder: PathBuf,
    pub commands: CommandsHere,
    /// Git's folders of the fix and of the repository, which the sandbox closes.
    pub git_folders: Vec<PathBuf>,
}

/// `folder` as an agent of the fix may be started in it. `is_granted`: whether the person let Atlas
/// into the checkout the fix was made from.
pub fn place_of_fix<R: Runtime>(
    app: &AppHandle<R>,
    fix_id: &str,
    folder: &str,
    is_granted: impl Fn(&Path) -> bool,
) -> Result<PlaceOfFix, NoFolderOfFix> {
    let found = fixes_root(app).and_then(|root| {
        let places = FixPlaces::of(&app.state::<FixStarts>(), &root, fix_id)?;
        Ok(PlaceOfFix {
            folder: places.folder_to_start_in(folder, is_granted)?,
            commands: CommandsHere::PROVEN,
            git_folders: places.git_folders()?,
        })
    });
    found.map_err(|why| {
        if why == WORKTREE_GONE {
            NoFolderOfFix::Gone
        } else {
            NoFolderOfFix::NotItsFolder
        }
    })
}

/// A name agent programs or Git read as settings, instructions or hooks, however the name spells it
/// (`comparable_name`): in any letter case, `.claude.`, `.claude::$INDEX_ALLOCATION`.
fn is_agent_config(name: &str) -> bool {
    comparable_name(name).is_none_or(|lower| AGENT_CONFIG_NAMES.contains(&lower.as_str()))
}

/// Whether the absolute `file_path` lies inside one of `roots` once links resolve, below no
/// `.git` entry and with no secret-looking name: the one place a fix's edits apply unasked.
pub fn inside_fix_roots(roots: &[PathBuf], file_path: Option<&str>) -> bool {
    let Some(text) = file_path else {
        return false;
    };
    if text != text.trim() || text.chars().any(is_hidden_or_control) {
        return false;
    }
    let raw = Path::new(text);
    if !raw.is_absolute() || raw.components().any(|part| part == Component::ParentDir) {
        return false;
    }
    if may_reach_another_computer(raw, roots.iter().map(PathBuf::as_path)) {
        return false;
    }
    let Some(resolved) = resolve_for_comparison(raw) else {
        return false;
    };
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

#[cfg(test)]
mod tests;
