//! The macOS sandbox a fix's command runs in without a card, on the pattern of
//! `work_status/agent_sessions/call.rs`: everything the program could do before, except open any
//! socket, write outside the fix's folders and its own temporary folder, or read what the person
//! keeps credentials in and Atlas's own data. Paths go in as parameters, never spliced into the
//! profile text.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use super::{Hidden, RunPlan};

pub(super) const SANDBOX_PROGRAM: &str = "/usr/bin/sandbox-exec";

/// Folders and files below the home folder that hold logins, keys and agents' own credentials.
const CREDENTIAL_PLACES: &[&str] = &[
    ".ssh",
    ".aws",
    ".gnupg",
    ".netrc",
    ".npmrc",
    ".pgpass",
    ".git-credentials",
    ".docker",
    ".kube",
    ".azure",
    ".gcloud",
    ".config/gcloud",
    ".config/gh",
    ".claude",
    ".claude.json",
    ".codex",
    ".zshrc.local",
    "Library/Keychains",
];

/// Devices a command may write to: discarding output and talking to its own terminal.
const WRITABLE_DEVICES: &str =
    r#"(literal "/dev/null") (literal "/dev/zero") (regex #"^/dev/tty") (regex #"^/dev/fd/")"#;

/// The profile for `roots` fix folders and `hidden` hidden places. Later rules win, so the fix's
/// folders stay readable inside the hidden app data folder. Only contents are hidden, not names:
/// resolving a path inside the worktree reads the metadata of every folder above it.
pub(super) fn profile(roots: usize, hidden: usize) -> String {
    let writable: String = (0..roots)
        .map(|index| format!(r#" (subpath (param "ROOT_{index}"))"#))
        .collect();
    let hidden_places: String = (0..hidden)
        .map(|index| format!(r#" (subpath (param "HIDDEN_{index}"))"#))
        .collect();
    let mut text = String::from("(version 1)(allow default)(deny network*)");
    text.push_str(&format!(
        r#"(deny file-write*)(allow file-write*{writable} (subpath (param "TEMP")) {WRITABLE_DEVICES})"#
    ));
    if hidden > 0 {
        text.push_str(&format!("(deny file-read-data{hidden_places})"));
        text.push_str(&format!(
            r#"(allow file-read-data{writable} (subpath (param "TEMP")))"#
        ));
    }
    text
}

/// Every place a command must not read, canonical; missing ones are left out.
fn hidden_places(hidden: &Hidden) -> Vec<PathBuf> {
    let mut places: Vec<PathBuf> = hidden
        .home
        .iter()
        .flat_map(|home| CREDENTIAL_PLACES.iter().map(move |place| home.join(place)))
        .collect();
    places.push(hidden.app_data.clone());
    places
        .into_iter()
        .filter_map(|place| std::fs::canonicalize(place).ok())
        .collect()
}

/// A fresh temporary folder for one command, removed when it is released.
pub(super) fn temp_folder(terminal_id: &str) -> Result<PathBuf, String> {
    let folder = std::env::temp_dir().join(format!("atlas-fix-{terminal_id}"));
    std::fs::create_dir(&folder).map_err(|err| format!("temp-failed:{err}"))?;
    std::fs::canonicalize(&folder).map_err(|err| format!("temp-failed:{err}"))
}

/// The variables every command starts with; the agent's own come after and may replace them.
fn base_environment(command: &mut Command, home: Option<&Path>, path_env: &str) {
    command.env_clear();
    if let Some(home) = home {
        command.env("HOME", home);
    }
    if !path_env.is_empty() {
        command.env("PATH", path_env);
    }
    for name in ["USER", "LOGNAME", "LANG"] {
        if let Some(value) = std::env::var_os(name) {
            command.env(name, value);
        }
    }
    command.env("TERM", "dumb");
}

/// The command as the agent asked, run in the sandbox from `cwd` (inside the roots).
pub(super) fn sandboxed_command(
    plan: &RunPlan,
    cwd: &Path,
    roots: &[PathBuf],
    temp: &Path,
    hidden: &Hidden,
    path_env: &str,
) -> Command {
    let home = hidden.home.as_deref();
    let hidden = hidden_places(hidden);
    let mut command = Command::new(SANDBOX_PROGRAM);
    crate::child_process::no_console::hide_console(&mut command);
    for (index, root) in roots.iter().enumerate() {
        command
            .arg("-D")
            .arg(format!("ROOT_{index}={}", root.display()));
    }
    for (index, place) in hidden.iter().enumerate() {
        command
            .arg("-D")
            .arg(format!("HIDDEN_{index}={}", place.display()));
    }
    command
        .arg("-D")
        .arg(format!("TEMP={}", temp.display()))
        .arg("-p")
        .arg(profile(roots.len(), hidden.len()))
        .arg(&plan.command)
        .args(&plan.args);
    base_environment(&mut command, home, path_env);
    command
        .env("TMPDIR", temp)
        .envs(plan.env.iter().map(|(name, value)| (name, value)))
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}

/// The command as the agent asked, after the person allowed it on a card: no sandbox, its own
/// working folder.
pub(super) fn approved_command(plan: &RunPlan, home: Option<&Path>, path_env: &str) -> Command {
    let mut command = Command::new(&plan.command);
    crate::child_process::no_console::hide_console(&mut command);
    command.args(&plan.args);
    base_environment(&mut command, home, path_env);
    command.envs(plan.env.iter().map(|(name, value)| (name, value)));
    if let Some(cwd) = &plan.cwd {
        command.current_dir(cwd);
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}
