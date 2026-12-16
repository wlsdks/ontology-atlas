use std::ffi::{OsStr, OsString};

use crate::acp::registry::snapshot;

/// Measured to keep subscription login without the parent environment; clearing it
/// for others on a guess would break tools that rely on env API keys.
const SANITIZED_ENV_RUNTIMES: &[&str] = &["claude-acp", "codex-acp"];

/// Not a sandbox: HOME and proxies stay. It keeps inherited API keys, routing and
/// dynamic-loader inputs from changing the session's auth or execution boundary.
const SHARED_RUNTIME_ENV: &[&str] = &[
    "HOME",
    "USERPROFILE",
    "HOMEDRIVE",
    "HOMEPATH",
    "APPDATA",
    "LOCALAPPDATA",
    "TMPDIR",
    "TMP",
    "TEMP",
    "LANG",
    "TZ",
    "USER",
    "USERNAME",
    "LOGNAME",
    "SHELL",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "NO_PROXY",
    "ALL_PROXY",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "NODE_EXTRA_CA_CERTS",
    "XDG_RUNTIME_DIR",
    "DBUS_SESSION_BUS_ADDRESS",
    "SYSTEMROOT",
    "WINDIR",
    "COMSPEC",
    "PATHEXT",
];

fn runtime_environment_key_allowed(runtime_id: &str, key: &OsStr) -> bool {
    // Windows names are case-insensitive, so mixed spellings are caught everywhere.
    let normalized = key.to_string_lossy().to_ascii_uppercase();
    SHARED_RUNTIME_ENV.contains(&normalized.as_str())
        || normalized.starts_with("LC_")
        || (runtime_id == "codex-acp"
            && matches!(normalized.as_str(), "CODEX_HOME" | "CODEX_CA_CERTIFICATE"))
}

/// `None` keeps inheritance for unverified executors; an empty `Some` clears everything.
fn sanitized_runtime_environment(
    runtime_id: &str,
    inherited: impl IntoIterator<Item = (OsString, OsString)>,
) -> Option<Vec<(OsString, OsString)>> {
    if !SANITIZED_ENV_RUNTIMES.contains(&runtime_id) {
        return None;
    }

    Some(
        inherited
            .into_iter()
            .filter(|(key, _)| runtime_environment_key_allowed(runtime_id, key))
            .collect(),
    )
}

/// The test process's own variables that `runtime_id`'s cleared environment drops, those whose
/// names are plain words: what an inherited API key would be, without writing to the
/// environment. Left out: `PATH`, which is replaced, `set_by_the_command`, and what a shell
/// sets itself.
#[cfg(all(test, unix))]
pub(crate) fn inherited_names_dropped_for(
    runtime_id: &str,
    set_by_the_command: &[&str],
) -> Vec<String> {
    const SET_BY_THE_SHELL: &[&str] = &["PWD", "OLDPWD", "SHLVL", "_"];
    let names: Vec<String> = std::env::vars_os()
        .filter(|(key, _)| {
            key != "PATH"
                && !set_by_the_command.iter().any(|name| key == *name)
                && !SET_BY_THE_SHELL.iter().any(|name| key == *name)
                && !runtime_environment_key_allowed(runtime_id, key)
        })
        .filter_map(|(key, _)| key.into_string().ok())
        .filter(|key| {
            key.chars()
                .next()
                .is_some_and(|first| !first.is_ascii_digit())
                && key
                    .chars()
                    .all(|character| character.is_ascii_alphanumeric() || character == '_')
        })
        .collect();
    assert!(
        !names.is_empty(),
        "the test process has a variable the session drops (cargo sets CARGO_*)"
    );
    names
}

/// A shell command that succeeds when any of `names` reached it in its environment. It reads
/// the environment, not shell variables, which a shell may set itself under the same name.
/// It first finds `PATH`, which every session has, and ends the script with status 3 when it
/// cannot, so a missing `env` or `grep` fails the test instead of reading as "none passed".
#[cfg(all(test, unix))]
pub(crate) fn any_passed_on_in_shell(names: &[String]) -> String {
    format!(
        "{{ /usr/bin/env | /usr/bin/grep -q '^PATH=' || exit 3; /usr/bin/env | /usr/bin/grep -qE '^({})='; }}",
        names.join("|")
    )
}

/// Measured: both adapters start through npx under the snapshot's cutoff.
const NPM_HARDENED_RUNTIMES: &[&str] = &["claude-acp", "codex-acp"];

/// A flag npm does not hand on (measured): what the adapter runs keeps its own npm settings.
pub(super) fn npx_hardening_flags(runtime_id: &str) -> Vec<String> {
    match snapshot().npm_dependency_cutoff.as_deref() {
        Some(cutoff) if NPM_HARDENED_RUNTIMES.contains(&runtime_id) => {
            vec![format!("--before={cutoff}")]
        }
        _ => Vec::new(),
    }
}

/// Session start and the login probe share one environment policy.
pub(crate) fn apply_runtime_environment(
    command: &mut std::process::Command,
    runtime_id: &str,
    child_path: &str,
) {
    if let Some(environment) = sanitized_runtime_environment(runtime_id, std::env::vars_os()) {
        command.env_clear();
        command.envs(environment);
    }
    // PATH is overwritten last with the path used to find the executor and CLI.
    command.env("PATH", child_path);
    if runtime_id == "codex-acp" {
        // codex-acp starts in this mode unless managed requirements hide it, and open-session.ts then
        // fails closed on set_mode; set after `env_clear` so the parent cannot replace it.
        command.env("INITIAL_AGENT_MODE", "read-only");
    }
}

#[cfg(test)]
mod tests;
