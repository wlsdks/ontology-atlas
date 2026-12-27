//! What a program Atlas asks for its version finds in its environment.

use std::ffi::{OsStr, OsString};

/// Not a sandbox: HOME and proxies stay. It keeps inherited API keys, routing and
/// dynamic-loader inputs from changing what the program that is asked runs.
const KEPT_VARIABLES: &[&str] = &[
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

fn is_kept(key: &OsStr) -> bool {
    // Windows names are case-insensitive, so mixed spellings are caught everywhere.
    let normalized = key.to_string_lossy().to_ascii_uppercase();
    KEPT_VARIABLES.contains(&normalized.as_str()) || normalized.starts_with("LC_")
}

fn kept_of(
    inherited: impl IntoIterator<Item = (OsString, OsString)>,
) -> impl Iterator<Item = (OsString, OsString)> {
    inherited.into_iter().filter(|(key, _)| is_kept(key))
}

/// Leaves `command` the variables above and `search_path` alone, whatever was set on it before.
pub(crate) fn clear_environment(command: &mut std::process::Command, search_path: &OsStr) {
    command
        .env_clear()
        .envs(kept_of(std::env::vars_os()))
        .env("PATH", search_path);
}

#[cfg(test)]
mod tests;
