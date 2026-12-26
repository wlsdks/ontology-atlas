//! What a fix conversation may do without a card. File edits inside one fix's folders, its worktree
//! and the check worktree beside it, found again through `fix_worktree::located` on every question
//! (decision ba95a928, its edit half): a fix discarded or moved has no folders, so nothing passes
//! for it any more. Commands run in the agent program's own sandbox where Atlas knows how to start
//! it that way (`agent_start`); everywhere else each command asks.

use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager, Runtime};

use super::placement::{
    comparable_name, may_reach_another_computer, ordinary_name, resolve_for_comparison,
    secret_word_in_file_name,
};
use workarounds::CommandsHere;
use workarounds::fix_worktree::{
    FixStarts, WORKTREE_GONE, check_worktree, common_dir, located, verified_admin,
};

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

/// A session started for one fix: what finds its folders again.
#[derive(Debug, Clone)]
pub(crate) struct FixSession {
    pub(crate) fix_id: String,
    /// `fix_worktree::fixes_root`, canonical.
    pub(crate) fixes_root: PathBuf,
    /// Set when the fix is discarded or removed, shared by every copy of the session: it keeps no
    /// folder even if a new fix is started under the same name.
    pub(crate) ended: Arc<AtomicBool>,
    /// The fix folder the conversation started in, the one place its edits apply unasked: the
    /// checking conversation cannot change the fix it judges, nor the fixing one the check.
    pub(crate) folder: PathBuf,
    /// How the agent was started so its commands run in its own sandbox; none when Atlas does not
    /// know how for this agent, and then each command asks.
    pub(crate) agent: Option<FixAgentStart>,
}

/// What a fix conversation's agent program starts with so it runs each shell command in its own
/// sandbox, writing only inside the fix worktree and its temporary folder, with no network, and
/// without a card. Git's folders stay closed to it, so Atlas commits the fix itself
/// (`fix_worktree::commit`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FixAgentStart {
    /// Variables added to the agent program's launch.
    #[serde(skip)]
    pub(crate) env: Vec<(String, String)>,
    /// `_meta` the screen sends with `session/new`.
    pub(crate) session_meta: Option<Value>,
    /// The mode the screen sets before the first prompt; a session that refuses it asks for
    /// every command.
    pub(crate) mode: String,
}

/// `agent_start` for the agent program `runtime_id` (`acp-registry.json`) started in one of the
/// fix's `folders`, worktrees of the repository whose `.git` is `common`. Its sandbox writes only
/// in the folder it started in, never in a Git folder of the fix or the repository's: the checking
/// conversation cannot change the fix it judges. Only the two pinned adapters whose sandboxes Atlas read are started
/// this way.
///
/// - Claude: client settings, which a repository's own settings cannot loosen, and no settings
///   file read at all (`settingSources`), so neither the repository's `.claude/` (its standing
///   allows, its commands left outside the sandbox, its hooks) nor any other file adds to them;
///   Atlas's own permissions come along instead. The sandbox must start or nothing runs; a
///   sandboxed command runs without a card, an unsandboxed one never; no host is reachable. The
///   `default` mode, since a new session starts in `auto`, where nothing is allowed unasked.
/// - Codex: `workspace-write`, which runs what its sandbox allows without asking and keeps every
///   `.git` read-only; no other writable folder and no network, whatever a settings file says.
///   Off (`CODEX_RUNS_WITHOUT_ASKING`): a Codex fix starts read-only and each command asks.
///
/// Only where a run proved the sandbox holds (`SANDBOX_PROVEN_HERE`): Claude's sandbox does not run
/// on Windows and needs bubblewrap on Linux, where `failIfUnavailable` would refuse the session, so
/// there a fix starts as any session does and each command asks.
pub(crate) fn agent_start(
    runtime_id: &str,
    folders: &[PathBuf],
    common: &Path,
) -> Option<FixAgentStart> {
    agent_start_where(SANDBOX_PROVEN_HERE, runtime_id, folders, common)
}

/// Whether this build's platform is one where an agent's own sandbox was run and held (macOS).
const SANDBOX_PROVEN_HERE: bool = matches!(CommandsHere::PROVEN, CommandsHere::InASandbox);

fn git_folders(folders: &[PathBuf], common: &Path) -> Vec<PathBuf> {
    let own = folders.iter().map(|folder| folder.join(".git"));
    own.chain([common.to_path_buf()]).collect()
}

pub(super) fn agent_start_where(
    sandbox_proven: bool,
    runtime_id: &str,
    folders: &[PathBuf],
    common: &Path,
) -> Option<FixAgentStart> {
    if !sandbox_proven {
        return None;
    }
    match runtime_id {
        "claude-acp" => {
            let closed = git_folders(folders, common);
            Some(FixAgentStart {
                env: Vec::new(),
                session_meta: Some(json!({ "claudeCode": { "options": {
                    "settingSources": [],
                    "settings": {
                        "permissions": agent_setup::isolation::isolated_claude_permissions(),
                        "sandbox": {
                            "enabled": true,
                            "failIfUnavailable": true,
                            "autoAllowBashIfSandboxed": true,
                            "allowUnsandboxedCommands": false,
                            "excludedCommands": [],
                            "network": { "allowedDomains": [], "strictAllowlist": true },
                            "filesystem": { "allowWrite": [], "denyWrite": closed },
                        },
                    },
                } } })),
                mode: "default".to_string(),
            })
        }
        "codex-acp" if CODEX_RUNS_WITHOUT_ASKING => Some(codex_start()),
        _ => None,
    }
}

/// Codex in `workspace-write`, with nothing writable beyond its folder and no network.
fn codex_start() -> FixAgentStart {
    FixAgentStart {
        env: vec![
            (
                "CODEX_CONFIG".to_string(),
                json!({ "sandbox_workspace_write": {
                    "writable_roots": [],
                    "network_access": false,
                } })
                .to_string(),
            ),
            (
                "INITIAL_AGENT_MODE".to_string(),
                "workspace-write".to_string(),
            ),
        ],
        session_meta: None,
        mode: "workspace-write".to_string(),
    }
}

/// Whether a Codex fix runs its commands in Codex's own sandbox without a card. Its sandbox and its
/// approvals held when they were run, but a turn in that mode cannot be narrowed to ask for its next
/// write: Codex takes a change of mode only from the next turn, so Atlas could only stop it.
const CODEX_RUNS_WITHOUT_ASKING: bool = false;

/// One fix's folders and the checked-out folder it was made from, spelled as every session's paths
/// are (`confined_files::verbatim::canonicalize`): the edit check resolves an agent's path that way
/// (`resolve_for_comparison`), and a vault session's folder is that way (`GrantedVault`). On
/// Windows that is `\\?\D:\…`, which `Path` never compares equal to the plain `D:\…` the fix
/// worktree code hands Git, so the plain spelling stops at this seam. Grants keep the plain spelling
/// and match a path in either (`grants::comparable`), so the checkout's grant check takes it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct FixPlaces {
    /// The fix worktree first, then its check worktree when one stands.
    pub(crate) folders: Vec<PathBuf>,
    pub(crate) checkout: PathBuf,
}

/// Everything a conversation started for `fix_id` needs before its agent starts: the session, the
/// folder it starts in (`fix_session_folder`), and how the agent starts (`agent_start`).
pub(crate) fn begin(
    app: &AppHandle,
    runtime_id: &str,
    fix_id: String,
    cwd: &str,
) -> Result<(PathBuf, FixSession), String> {
    let mut fix = without_a_folder(app, fix_id)?;
    let starts = app.state::<FixStarts>();
    let folder = fix_session_folder(&fix, &starts, cwd)?;
    fix.folder.clone_from(&folder);
    let places = fix.places(&starts)?;
    let common = common_dir(&places.checkout)?;
    fix.agent = agent_start(runtime_id, &places.folders, &common);
    Ok((folder, fix))
}

fn without_a_folder<R: Runtime>(app: &AppHandle<R>, fix_id: String) -> Result<FixSession, String> {
    Ok(FixSession {
        fix_id,
        fixes_root: workarounds::fix_worktree::fixes_root(app)?,
        ended: Arc::default(),
        folder: PathBuf::new(),
        agent: None,
    })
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

/// `folder` as an agent of the fix may be started in it.
pub fn place_of_fix<R: Runtime>(
    app: &AppHandle<R>,
    fix_id: &str,
    folder: &str,
) -> Result<PlaceOfFix, NoFolderOfFix> {
    let fix = without_a_folder(app, fix_id.to_owned());
    let found = fix.and_then(|fix| {
        let starts = app.state::<FixStarts>();
        let folder = fix_session_folder(&fix, &starts, folder)?;
        let places = fix.places(&starts)?;
        Ok(PlaceOfFix {
            folder,
            commands: CommandsHere::PROVEN,
            git_folders: git_folders(&places.folders, &common_dir(&places.checkout)?),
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

impl FixSession {
    /// The session's own folder while the fix still has it; none once discarded or moved.
    pub(crate) fn roots(&self, starts: &FixStarts) -> Result<Vec<PathBuf>, String> {
        let folders = self.places(starts)?.folders;
        Ok(folders
            .into_iter()
            .filter(|folder| *folder == self.folder)
            .collect())
    }

    pub(crate) fn places(&self, starts: &FixStarts) -> Result<FixPlaces, String> {
        let gone = || WORKTREE_GONE.to_string();
        if self.ended.load(Ordering::Relaxed) {
            return Err(gone());
        }
        let fix = located(starts, &self.fixes_root, &self.fix_id)?;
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
        Ok(FixPlaces { folders, checkout })
    }
}

/// The folder a fix conversation starts in: `cwd` must be one of the fix's own folders, made from
/// a checkout the person granted. The vault rules' grant check does not apply: Atlas made these.
/// Spelled as `FixPlaces` is, as a vault session's folder.
pub(crate) fn fix_session_folder(
    fix: &FixSession,
    starts: &FixStarts,
    cwd: &str,
) -> Result<PathBuf, String> {
    let places = fix.places(starts)?;
    let folder = confined_files::verbatim::canonicalize(cwd)
        .map_err(|err| format!("cwd-unreadable:{err}"))?;
    if !places.folders.contains(&folder) {
        return Err("fix-cwd-outside".to_string());
    }
    let granted = granted_vault::is_source_granted(&places.checkout)
        || granted_vault::is_vault_granted(&places.checkout);
    if !granted {
        return Err("fix-checkout-not-granted".to_string());
    }
    Ok(folder)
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
    if text != text.trim() || text.chars().any(super::placement::is_hidden_or_control) {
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
pub(crate) mod fixture;
#[cfg(test)]
mod tests;
