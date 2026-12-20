//! ACP's client `terminal` methods for a fix or check conversation (decision ba95a928): a command
//! whose working folder lies inside that fix's own folders runs at once inside Atlas's sandbox,
//! network denied and writes confined to those folders. Anything more waits for a card: a working
//! folder elsewhere, `git push|pull|merge|remote|fetch`, and `gh`. Only the person's yes on that
//! card runs the command as the agent asked, outside the sandbox. A session started for no fix
//! has no terminal at all.
//!
//! No adapter Atlas ships calls these today: Claude's and Codex's run shell commands in their own
//! process, so their commands keep the ordinary permission card. A fix session's agent runs its
//! commands through Atlas's MCP tool `run_in_fix_worktree` instead, in the same `fix-sandbox`.
//!
//! The sandbox is macOS's, so only there does a command start; elsewhere `running` is
//! `running_elsewhere`, whose start answers that fix commands run only on macOS.

#[cfg_attr(not(target_os = "macos"), path = "acp_terminal/running_elsewhere.rs")]
mod running;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::acp::session::AcpSessions;
use crate::acp::session::fix_scope::FixSession;
use crate::workarounds::fix_worktree::FixStarts;
use fix_sandbox::{Program, Refusal, Scope};
use running::Terminal;

/// What a command keeps of its output when the agent names no limit, and the most it may keep.
const OUTPUT_LIMIT_BYTES: usize = 1024 * 1024;
/// Commands waiting on a card at once, across sessions; the oldest is forgotten past this.
const WAITING_CARDS: usize = 16;

/// The terminals open while the app runs, by id, and the commands waiting on a card.
#[derive(Default)]
pub(crate) struct AcpTerminals(Mutex<Registry>);

#[derive(Default)]
struct Registry {
    running: HashMap<String, Arc<Terminal>>,
    /// By card token, in the order they were asked.
    waiting: Vec<(String, WaitingCard)>,
}

struct WaitingCard {
    owner: Owner,
    plan: RunPlan,
}

/// The session and fix a command belongs to.
pub(crate) struct Owner {
    pub(crate) session_id: String,
    pub(crate) fix_id: String,
}

/// One variable of a command's environment, as ACP sends it.
#[derive(Debug, Clone, Deserialize)]
pub(crate) struct TerminalEnvVariable {
    name: String,
    value: String,
}

/// A command exactly as the agent asked for it.
#[derive(Debug, Clone)]
pub(crate) struct RunPlan {
    pub(crate) command: String,
    pub(crate) args: Vec<String>,
    pub(crate) env: Vec<(String, String)>,
    pub(crate) cwd: Option<String>,
    pub(crate) output_limit: usize,
}

/// A started command, or why it waits on a card. The token names the waiting command; the screen
/// sends it back only after the person allowed it, and Rust runs what it kept, never a new request.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum TerminalCreated {
    Started {
        #[serde(rename = "terminalId")]
        terminal_id: String,
    },
    NeedsCard {
        token: String,
        reason: CardReason,
    },
}

/// Why a command cannot run without the person.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum CardReason {
    /// Its working folder is not inside the fix's folders.
    CwdOutsideFix,
    /// It reaches a remote or merges: `git push|pull|merge|remote|fetch`.
    GitRemoteOrMerge,
    /// The GitHub command line.
    Gh,
}

impl From<Refusal> for CardReason {
    fn from(refusal: Refusal) -> Self {
        match refusal {
            Refusal::GitRemoteOrMerge => Self::GitRemoteOrMerge,
            Refusal::Gh => Self::Gh,
        }
    }
}

/// How a command ended.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalExit {
    exit_code: Option<i32>,
    signal: Option<String>,
}

/// A command's output so far.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalOutput {
    output: String,
    truncated: bool,
    exit_status: Option<TerminalExit>,
}

impl AcpTerminals {
    fn registry(&self) -> Result<std::sync::MutexGuard<'_, Registry>, String> {
        self.0
            .lock()
            .map_err(|_| "terminal-registry-poisoned".to_string())
    }

    fn terminal(&self, session_id: &str, terminal_id: &str) -> Result<Arc<Terminal>, String> {
        self.registry()?
            .running
            .get(terminal_id)
            .filter(|terminal| terminal.owner.session_id == session_id)
            .cloned()
            .ok_or_else(|| "terminal-not-found".to_string())
    }

    /// Ends and forgets every command of `session_id`, and its waiting cards.
    pub(crate) fn release_session(&self, session_id: &str) {
        self.release_where(|owner| owner.session_id == session_id);
    }

    /// Ends and forgets every command of fix `fix_id` in any session, and its waiting cards:
    /// discarding the fix calls this before it deletes the worktree.
    pub(crate) fn release_fix(&self, fix_id: &str) {
        for parent in self.release_where(|owner| owner.fix_id == fix_id) {
            // Only an empty folder goes; a command started meanwhile may still use it.
            // sandbox-residue: an empty folder of Atlas's, which `remove_dir` never follows.
            let _ = std::fs::remove_dir(parent);
        }
    }

    /// Releases every matching command and card; answers its temporary folders' parents.
    fn release_where(&self, matches: impl Fn(&Owner) -> bool) -> Vec<PathBuf> {
        let ended: Vec<Arc<Terminal>> = match self.0.lock() {
            Ok(mut registry) => {
                registry.waiting.retain(|(_, card)| !matches(&card.owner));
                let ids: Vec<String> = registry
                    .running
                    .iter()
                    .filter(|(_, terminal)| matches(&terminal.owner))
                    .map(|(id, _)| id.clone())
                    .collect();
                ids.iter()
                    .filter_map(|id| registry.running.remove(id))
                    .collect()
            }
            Err(_) => return Vec::new(),
        };
        let mut parents = Vec::new();
        for terminal in ended {
            terminal.release();
            parents.extend(terminal.temp_parent());
        }
        parents
    }

    /// Ends every command, at app shutdown.
    pub(crate) fn release_all(&self) {
        let ended: Vec<Arc<Terminal>> = match self.0.lock() {
            Ok(mut registry) => {
                registry.waiting.clear();
                registry
                    .running
                    .drain()
                    .map(|(_, terminal)| terminal)
                    .collect()
            }
            Err(_) => return,
        };
        for terminal in ended {
            terminal.release();
        }
    }
}

/// The whole decision for one `terminal/create`. `approval` is a card token the person allowed.
pub(crate) fn create_terminal(
    sessions: &AcpSessions,
    starts: &FixStarts,
    terminals: &AcpTerminals,
    session_id: &str,
    plan: RunPlan,
    approval: Option<&str>,
    home: Option<&Path>,
) -> Result<TerminalCreated, String> {
    let fix = sessions
        .fix_session(session_id)?
        .ok_or("not-a-fix-session")?;
    // A discarded fix has no folders, and nothing of it runs any more, asked or not; nor does an
    // untrusted one, whose folders Git outside the sandbox would follow somewhere else. Finding
    // the scope walks them again, so a card-approved command starts only on checked folders.
    let scope = fix.scope(starts, home).map_err(|code| {
        if code == fix_sandbox::UNTRUSTED_CODE {
            fix_sandbox::UNTRUSTED_LINE.to_string()
        } else {
            code
        }
    })?;
    if let Some(token) = approval {
        let plan = take_card(terminals, session_id, token)?;
        return start(terminals, session_id, &fix, &scope, plan, home, false);
    }
    let reason = fix_sandbox::refusal(&plan.command, &plan.args)
        .map(CardReason::from)
        .or_else(|| {
            fix_sandbox::command_folder(&scope.places.folders, plan.cwd.as_deref())
                .is_none()
                .then_some(CardReason::CwdOutsideFix)
        });
    if let Some(reason) = reason {
        let token = uuid::Uuid::new_v4().to_string();
        let mut registry = terminals.registry()?;
        if registry.waiting.len() >= WAITING_CARDS {
            registry.waiting.remove(0);
        }
        registry.waiting.push((
            token.clone(),
            WaitingCard {
                owner: Owner {
                    session_id: session_id.to_string(),
                    fix_id: fix.fix_id.clone(),
                },
                plan,
            },
        ));
        return Ok(TerminalCreated::NeedsCard { token, reason });
    }
    start(terminals, session_id, &fix, &scope, plan, home, true)
}

fn take_card(terminals: &AcpTerminals, session_id: &str, token: &str) -> Result<RunPlan, String> {
    let mut registry = terminals.registry()?;
    let index = registry
        .waiting
        .iter()
        .position(|(kept, card)| kept == token && card.owner.session_id == session_id)
        .ok_or("card-not-found")?;
    Ok(registry.waiting.remove(index).1.plan)
}

fn start(
    terminals: &AcpTerminals,
    session_id: &str,
    fix: &FixSession,
    scope: &Scope,
    plan: RunPlan,
    home: Option<&Path>,
    sandboxed: bool,
) -> Result<TerminalCreated, String> {
    let terminal_id = format!("term-{}", uuid::Uuid::new_v4());
    let owner = Owner {
        session_id: session_id.to_string(),
        fix_id: fix.fix_id.clone(),
    };
    let program = Program {
        command: &plan.command,
        args: &plan.args,
        env: &plan.env,
    };
    let terminal = if sandboxed {
        let cwd = fix_sandbox::command_folder(&scope.places.folders, plan.cwd.as_deref())
            .ok_or("fix-cwd-outside")?;
        let end = fix_sandbox::CommandEnd::before(scope)?;
        let temp = fix_sandbox::temp_folder(&scope.places.temp_parent, &terminal_id)?;
        let mut command = fix_sandbox::sandboxed_command(program, &cwd, scope, &temp);
        crate::child_process::no_console::hide_console(&mut command);
        Terminal::spawn(owner, command, plan.output_limit, Some(temp), Some(end))?
    } else {
        let cwd = plan.cwd.as_deref().map(Path::new);
        let mut command = fix_sandbox::approved_command(program, cwd, home, &fix.path_env);
        crate::child_process::no_console::hide_console(&mut command);
        Terminal::spawn(owner, command, plan.output_limit, None, None)?
    };
    terminals
        .registry()?
        .running
        .insert(terminal_id.clone(), Arc::new(terminal));
    Ok(TerminalCreated::Started { terminal_id })
}

fn home_folder() -> Option<PathBuf> {
    std::env::var_os("HOME").map(PathBuf::from)
}

/// `terminal/create`'s fields as the agent sent them.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalRequest {
    command: String,
    #[serde(default)]
    args: Vec<String>,
    #[serde(default)]
    env: Vec<TerminalEnvVariable>,
    cwd: Option<String>,
    output_byte_limit: Option<u64>,
}

/// Checks, just before the person's yes on the agent's own shell command reaches the agent in the
/// Atlas session `session_id`, that the command's fix may still run anything: the fix is found
/// again and its Git folders walked (`FixSession::places`). That command runs outside the sandbox,
/// so an untrusted fix answers `UNTRUSTED_LINE` and any other failure its code; the screen then
/// refuses. A session started for no fix has nothing to check.
#[tauri::command(async)]
pub(crate) fn acp_fix_shell_check(
    sessions: State<'_, AcpSessions>,
    starts: State<'_, FixStarts>,
    session_id: String,
) -> Result<(), String> {
    fix_shell_check(&sessions, &starts, &session_id)
}

pub(crate) fn fix_shell_check(
    sessions: &AcpSessions,
    starts: &FixStarts,
    session_id: &str,
) -> Result<(), String> {
    let Some(fix) = sessions.fix_session(session_id)? else {
        return Ok(());
    };
    fix.places(starts).map(|_| ()).map_err(|code| {
        if code == fix_sandbox::UNTRUSTED_CODE {
            fix_sandbox::UNTRUSTED_LINE.to_string()
        } else {
            code
        }
    })
}

/// Starts `request` for the Atlas session `session_id` (the id `acp_start` returned), or answers
/// that it waits on a card.
#[tauri::command(async)]
pub(crate) fn acp_terminal_create(
    sessions: State<'_, AcpSessions>,
    starts: State<'_, FixStarts>,
    terminals: State<'_, AcpTerminals>,
    session_id: String,
    request: TerminalRequest,
    approval: Option<String>,
) -> Result<TerminalCreated, String> {
    let output_limit = request
        .output_byte_limit
        .map_or(OUTPUT_LIMIT_BYTES, |limit| {
            usize::try_from(limit).unwrap_or(OUTPUT_LIMIT_BYTES)
        })
        .min(OUTPUT_LIMIT_BYTES);
    let plan = RunPlan {
        command: request.command,
        args: request.args,
        env: request
            .env
            .into_iter()
            .map(|var| (var.name, var.value))
            .collect(),
        cwd: request.cwd,
        output_limit,
    };
    create_terminal(
        &sessions,
        &starts,
        &terminals,
        &session_id,
        plan,
        approval.as_deref(),
        home_folder().as_deref(),
    )
}

#[tauri::command(async)]
pub(crate) fn acp_terminal_output(
    terminals: State<'_, AcpTerminals>,
    session_id: String,
    terminal_id: String,
) -> Result<TerminalOutput, String> {
    Ok(terminals.terminal(&session_id, &terminal_id)?.output())
}

/// Waits until the command ends.
#[tauri::command]
pub(crate) async fn acp_terminal_wait(
    terminals: State<'_, AcpTerminals>,
    session_id: String,
    terminal_id: String,
) -> Result<TerminalExit, String> {
    let terminal = terminals.terminal(&session_id, &terminal_id)?;
    terminal.wait().await
}

#[tauri::command(async)]
pub(crate) fn acp_terminal_kill(
    terminals: State<'_, AcpTerminals>,
    session_id: String,
    terminal_id: String,
) -> Result<(), String> {
    terminals.terminal(&session_id, &terminal_id)?.kill();
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn acp_terminal_release(
    terminals: State<'_, AcpTerminals>,
    session_id: String,
    terminal_id: String,
) -> Result<(), String> {
    let terminal = terminals.terminal(&session_id, &terminal_id)?;
    terminals.registry()?.running.remove(&terminal_id);
    terminal.release();
    Ok(())
}

#[cfg(target_os = "macos")]
#[cfg(test)]
mod tests;
