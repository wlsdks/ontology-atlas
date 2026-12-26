//! What a fix conversation over ACP may do without a card. File edits inside the folder it was started
//! in, one of the fix's own (`workarounds::fix_folders`). Commands run in the agent program's own
//! sandbox where Atlas knows how to start it that way (`agent_start`); everywhere else each command
//! asks.

use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

use workarounds::CommandsHere;
use workarounds::fix_folders::FixPlaces;
use workarounds::fix_worktree::{FixStarts, WORKTREE_GONE};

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

/// `agent_start` for the agent program `runtime_id` (`acp-registry.json`) started in one of a
/// fix's folders, whose Git folders are `closed`. Its sandbox writes only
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
pub(crate) fn agent_start(runtime_id: &str, closed: &[PathBuf]) -> Option<FixAgentStart> {
    agent_start_where(SANDBOX_PROVEN_HERE, runtime_id, closed)
}

/// Whether this build's platform is one where an agent's own sandbox was run and held (macOS).
const SANDBOX_PROVEN_HERE: bool = matches!(CommandsHere::PROVEN, CommandsHere::InASandbox);

pub(super) fn agent_start_where(
    sandbox_proven: bool,
    runtime_id: &str,
    closed: &[PathBuf],
) -> Option<FixAgentStart> {
    if !sandbox_proven {
        return None;
    }
    match runtime_id {
        "claude-acp" => Some(FixAgentStart {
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
        }),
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

/// Everything a conversation started for `fix_id` needs before its agent starts: the session, the
/// folder it starts in (`folder_to_start_in`), and how the agent starts (`agent_start`).
pub(crate) fn begin(
    app: &AppHandle,
    runtime_id: &str,
    fix_id: String,
    cwd: &str,
) -> Result<(PathBuf, FixSession), String> {
    let fixes_root = workarounds::fix_worktree::fixes_root(app)?;
    let places = FixPlaces::of(&app.state::<FixStarts>(), &fixes_root, &fix_id)?;
    let folder = places.folder_to_start_in(cwd, |checkout| {
        granted_vault::is_source_granted(checkout) || granted_vault::is_vault_granted(checkout)
    })?;
    let agent = agent_start(runtime_id, &places.git_folders()?);
    let fix = FixSession {
        fix_id,
        fixes_root,
        ended: Arc::default(),
        folder: folder.clone(),
        agent,
    };
    Ok((folder, fix))
}

impl FixSession {
    /// The session's own folder while the fix still has it; none once discarded or moved.
    pub(crate) fn roots(&self, starts: &FixStarts) -> Result<Vec<PathBuf>, String> {
        if self.ended.load(Ordering::Relaxed) {
            return Err(WORKTREE_GONE.to_string());
        }
        let folders = FixPlaces::of(starts, &self.fixes_root, &self.fix_id)?.folders;
        Ok(folders
            .into_iter()
            .filter(|folder| *folder == self.folder)
            .collect())
    }
}

#[cfg(test)]
pub(crate) mod fixture;
#[cfg(test)]
mod tests;
