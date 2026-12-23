mod credential_mirror;
mod current_login;
mod keychain;
mod login_lock;
mod removal;
mod sign_in;

pub(crate) use current_login::{ClaudeFolder, CurrentLogin, holds_app_login};
#[cfg(all(target_os = "macos", test))]
pub(crate) use keychain::test_support as test_keychain;
pub(crate) use login_lock::{hold_login, hold_questions};
pub(crate) use removal::{
    KeptSignIn, NotRemoved, PASSWORD_DIALOG_TIME, clear_app_folder, gone, kept_for,
    remove_app_login, remove_tree,
};
pub(crate) use sign_in::{
    SIGN_IN_FOLDER_ENV, SignInPress, StillRunning, is_under_way as sign_in_is_under_way,
    sign_in_command, signed_in_here, stop_sign_in, stop_sign_in_for,
};
#[cfg(all(unix, test))]
pub(crate) use sign_in::{
    TEST_ATTEMPTS, is_running as sign_in_is_running, tests::sign_in_isolated,
};

use std::path::{Path, PathBuf};

use super::bounded_command::{LOGIN_PROBE_TIMEOUT, bounded_output};
use super::registry::chat_eligible;
#[cfg(target_os = "macos")]
use credential_mirror::claude_credentials_service;
use credential_mirror::{Mirrored, mirror_terminal_login};
use current_login::{CopyOutcome, note_copy};
#[cfg(target_os = "macos")]
use keychain::{Lookup, look_up, tidy_away};

/// Only measured executors: guessed env vars or credential files silently break login.
#[derive(Debug, Clone, Copy)]
pub(crate) struct IsolationSpec {
    pub id: &'static str,
    pub config_env: &'static str,
    /// Linked, not copied, so isolation keeps the login working.
    pub credentials_file: &'static str,
    pub user_config_dir: &'static str,
    /// The settings file `prepare_isolated_config` writes, whose presence says the folder is prepared.
    pub settings_file: &'static str,
    /// What the agent keeps its conversations in, and lists them from. Remove and Reconnect leave
    /// these and delete everything else, so a file nobody listed here never keeps an account.
    pub chats: &'static [&'static str],
}

impl IsolationSpec {
    pub(crate) fn dir(&self, app_data_dir: &Path) -> PathBuf {
        app_data_dir.join("agent-config").join(self.id)
    }

    /// Claude Code on macOS keeps a login in a keychain item named after the folder; Codex keeps
    /// its own in the folder's file.
    #[cfg(target_os = "macos")]
    fn keeps_login_in_keychain(&self) -> bool {
        self.id == "claude-acp"
    }
}

const ISOLATION: &[IsolationSpec] = &[
    IsolationSpec {
        id: "claude-acp",
        config_env: "CLAUDE_CONFIG_DIR",
        credentials_file: ".credentials.json",
        user_config_dir: ".claude",
        settings_file: "settings.json",
        chats: &["projects"],
    },
    IsolationSpec {
        id: "codex-acp",
        config_env: "CODEX_HOME",
        credentials_file: "auth.json",
        user_config_dir: ".codex",
        settings_file: "config.toml",
        // Codex builds the rest (`state_<n>.sqlite`) again from these; a chat's name is only in the
        // index.
        chats: &["sessions", "archived_sessions", "session_index.jsonl"],
    },
];

pub(crate) fn isolation_for(id: &str) -> Option<&'static IsolationSpec> {
    ISOLATION.iter().find(|s| s.id == id)
}

/// Claude Code deletes a chat nobody opened for this many days, 30 unless told otherwise. A chat
/// Remove promised to keep must not go that way later.
const KEPT_CHAT_DAYS: u32 = 3650;

/// Sessions never inherit the user's global settings: pre-allowed entries such as `Bash(*)`
/// pass in every mode, so these settings, not the protocol, make the gate. Nothing is allowed;
/// only secret files are denied.
fn isolated_claude_settings() -> String {
    let settings = serde_json::json!({
        "permissions": isolated_claude_permissions(),
        "cleanupPeriodDays": KEPT_CHAT_DAYS,
    });
    format!("{settings:#}\n")
}

/// The permissions Atlas's Claude settings carry: no standing allow, and no read of a secret.
pub(crate) fn isolated_claude_permissions() -> serde_json::Value {
    let deny: Vec<String> = secret_read_patterns()
        .iter()
        .map(|pattern| format!("Read(//**/{pattern})"))
        .collect();
    serde_json::json!({ "defaultMode": "default", "allow": [], "deny": deny, "ask": [] })
}

/// Names that are a secret whatever their folder: Read refuses them, and Grep and Glob leave them
/// out of a search, which runs without a card inside the project. A name that only may be one
/// (`.config`, `auth.json`) is left out, since a deny cannot be allowed back: a read of it asks,
/// a search returns it. A repository's own folder (`.git`, `.hg`, `.svn`) is not one: Claude Code
/// turns a read deny into a sandbox deny, and then `git status` fails; writes to it stay closed.
const SECRET_NAMES: &[&str] = &[
    ".ssh",
    ".ssh/**",
    ".aws",
    ".aws/**",
    ".gnupg",
    ".gnupg/**",
    ".docker",
    ".docker/**",
    ".kube",
    ".kube/**",
    ".azure",
    ".azure/**",
    ".gcloud",
    ".gcloud/**",
    ".env",
    ".env.*",
    ".envrc",
    ".dev.vars",
    ".npmrc",
    ".netrc",
    ".pypirc",
    ".git-credentials",
    ".htpasswd",
    ".dockercfg",
    ".pgpass",
    ".boto",
    ".s3cfg",
    "kubeconfig",
    ".yarnrc.yml",
    ".terraformrc",
    ".my.cnf",
    ".mcp.json",
    "*.pem",
    "*.key",
    "*.p8",
    "*.p12",
    "*.pfx",
    "*.jks",
    "*.keystore",
    "*.gpg",
    "*.kdbx",
    "*.ppk",
    "*.tfstate",
    "*.tfstate.*",
    "*.tfvars",
    "id_rsa*",
    "id_dsa*",
    "id_ecdsa*",
    "id_ed25519*",
    "kubeconfig*",
    "*htpasswd*",
    "settings.local.json",
    "env.local",
    "env.production",
    "env.development",
    "env.staging",
];

/// A word that names a secret when it stands between separators in a data file's name
/// (`github-token.txt`, `prod.env.json`); in a source or prose name (`PasswordResetForm.tsx`,
/// `password-reset.md`) it does not. `*` joins spellings (`api_key`, `api-key`, `apikey`).
const SECRET_WORDS: &[&str] = &[
    "env",
    "token",
    "key",
    "keys",
    "secret",
    "secrets",
    "credential",
    "credentials",
    "password",
    "passwords",
    "passwd",
    "api*key",
    "private*key",
    "service*account",
    "private",
];

/// Words that are a secret file as a whole name (`token`, `.aws/credentials`).
const BARE_SECRET_NAMES: &[&str] = &["token", "key", "password", "passwd", "credentials"];

/// Data and config extensions; `y*ml` is yml and yaml, `c*[fg]` cfg and conf.
const DATA_EXTENSIONS: &[&str] = &[
    "json",
    "y*ml",
    "toml",
    "txt",
    "ini",
    "c*[fg]",
    "properties",
    "xml",
    "csv",
    "db",
    "sqlite",
];

/// The deny patterns, `[-_.]` standing for a separator; the agent's matcher reads `*` and a
/// class but not `{a,b}`, so each word and extension is its own pattern. O(words x extensions).
fn secret_read_patterns() -> Vec<String> {
    const SEPARATOR: &str = "[-_.]";
    let mut patterns: Vec<String> = SECRET_NAMES.iter().map(|name| (*name).to_owned()).collect();
    for word in SECRET_WORDS {
        // A pattern also hides a folder of that name, and `secrets/` or `private/` often holds
        // source; only words that rarely name a folder stand alone.
        if BARE_SECRET_NAMES.contains(word) {
            patterns.push((*word).to_owned());
        }
        if *word != "private" {
            patterns.push(format!("*{SEPARATOR}{word}"));
        }
        for extension in DATA_EXTENSIONS {
            patterns.push(format!("{word}.{extension}"));
            patterns.push(format!("*{SEPARATOR}{word}.{extension}"));
            patterns.push(format!("{word}{SEPARATOR}*.{extension}"));
            patterns.push(format!("*{SEPARATOR}{word}{SEPARATOR}*.{extension}"));
        }
    }
    // These languages join words without a separator, and the matcher compares bytes.
    for word in name_match::secret_word_spellings() {
        for extension in DATA_EXTENSIONS {
            patterns.push(match word.strip_suffix('.') {
                Some(last) => format!("*{last}.{extension}"),
                None => format!("*{word}*.{extension}"),
            });
        }
    }
    patterns
}

/// Not inherited from `~/.codex/config.toml`. The `ontology-atlas` block gates the vault's own
/// project registration, which a session loads even from an isolated home (decision (111)).
/// Its `command`/`args` are placeholders: codex merges this env into the vault's own entry, and `crates/mcp-server/src/consent/mod.rs` reads the switch.
const ISOLATED_CODEX_CONFIG: &str = r#"approval_policy = "on-request"
sandbox_mode = "read-only"

[mcp_servers.ontology-atlas]
command = "node"
args = []

[mcp_servers.ontology-atlas.env]
OATLAS_WRITE_CONSENT = "on"
"#;

/// Rewrites our settings every time so the gate cannot be left open by an edit, and
/// links credentials instead of copying secrets. No original credentials means no link.
pub(crate) fn prepare_isolated_config(
    runtime_id: &str,
    app_data_dir: &Path,
    home: Option<&Path>,
    cli: Option<&Path>,
    path_env: &str,
) -> Result<PathBuf, String> {
    let (spec, dir) = prepare_folder(runtime_id, app_data_dir)?;
    if let Some(home) = home {
        bring_terminal_login(spec, &dir, home, cli, path_env)?;
    }
    Ok(dir)
}

/// The folder for a sign-in the person is about to make in it: the gate is in place, the terminal's
/// login is not copied, and a link to the terminal's file is taken down so the new sign-in is not
/// written through it.
pub(crate) fn prepare_for_sign_in(
    runtime_id: &str,
    app_data_dir: &Path,
) -> Result<PathBuf, String> {
    let (spec, dir) = prepare_folder(runtime_id, app_data_dir)?;
    let file = dir.join(spec.credentials_file);
    if file.is_symlink() {
        std::fs::remove_file(&file).map_err(|err| format!("credentials-link-failed:{err}"))?;
    }
    Ok(dir)
}

fn prepare_folder(
    runtime_id: &str,
    app_data_dir: &Path,
) -> Result<(&'static IsolationSpec, PathBuf), String> {
    // Unmeasured executors report not isolated: a guessed env var silently breaks login.
    let spec =
        isolation_for(runtime_id).ok_or_else(|| format!("isolation-unsupported:{runtime_id}"))?;

    let dir = spec.dir(app_data_dir);
    std::fs::create_dir_all(&dir).map_err(|err| format!("config-dir-failed:{err}"))?;

    let settings = if spec.id == "codex-acp" {
        ISOLATED_CODEX_CONFIG.to_owned()
    } else {
        isolated_claude_settings()
    };
    std::fs::write(dir.join(spec.settings_file), settings)
        .map_err(|err| format!("settings-write-failed:{err}"))?;

    Ok((spec, dir))
}

/// Copies the terminal's login into the folder, or links its file. Not while a sign-in started
/// here runs for the folder: the person is replacing that login.
fn bring_terminal_login(
    spec: &IsolationSpec,
    dir: &Path,
    home: &Path,
    cli: Option<&Path>,
    path_env: &str,
) -> Result<(), String> {
    if sign_in::is_running(dir) {
        return Ok(());
    }
    let mirrored = if spec.id == "claude-acp" {
        mirror_terminal_login(dir, home)
    } else {
        Mirrored::Nothing
    };
    let source = home.join(spec.user_config_dir).join(spec.credentials_file);
    let link = dir.join(spec.credentials_file);
    match mirrored {
        Mirrored::InKeychain => {
            // Once the keychain carries the login, the symlink comes down, or Claude Code
            // migrates the linked file over the mirror. Only a symlink is removed, never a real file.
            if link.is_symlink() {
                let _ = std::fs::remove_file(&link);
            }
            note_copy(dir, CopyOutcome::Worked);
        }
        _ if source.exists() => {
            let linked = link_credentials(&source, &link);
            note_copy(
                dir,
                match linked {
                    Ok(()) => CopyOutcome::Worked,
                    Err(_) => CopyOutcome::NotLinked,
                },
            );
            linked?;
            // Clear the shadow only once the link exists; otherwise the app-side entry may be
            // the only working login.
            clear_shadowing_credentials(dir, cli, path_env);
        }
        #[cfg(target_os = "macos")]
        Mirrored::WriteFailed => {
            note_copy(dir, CopyOutcome::KeychainRefused(std::time::Instant::now()));
        }
        Mirrored::Nothing => {}
    }
    Ok(())
}

/// Claude Code reads the keychain before the linked file, so an app-folder item
/// shadows the link. Failure is silent so a blocked keychain never stops the app.
fn clear_shadowing_credentials(config_dir: &Path, cli: Option<&Path>, path_env: &str) {
    #[cfg(target_os = "macos")]
    {
        let service = claude_credentials_service(config_dir);
        // Check first: deleting a missing item can raise a macOS approval dialog.
        if look_up(&service) != Lookup::Present {
            return;
        }

        // Never delete an item that still works; ask the CLI rather than trust timestamps,
        // which a failed refresh re-stamps. Without the CLI, do nothing.
        let Some(cli) = cli else {
            return;
        };
        let probe = isolated_status_command(cli, config_dir, path_env);
        let Some(stdout) = bounded_output(probe, LOGIN_PROBE_TIMEOUT) else {
            return;
        };
        if !claude_status_is_logged_out(&stdout) {
            return;
        }

        tidy_away(&["-s", &service]);
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (config_dir, cli, path_env);
    }
}

/// `claude auth status` for the app's folder, in the session's cleared environment: an
/// inherited `ANTHROPIC_API_KEY` answers "logged in" for a folder the session cannot use.
fn isolated_status_command(cli: &Path, config_dir: &Path, path_env: &str) -> std::process::Command {
    let mut command = std::process::Command::new(cli);
    crate::child_process::no_console::hide_console(&mut command);
    crate::child_process::working_dir::run_from_temp_dir(&mut command);
    super::launch::runtime_environment::apply_runtime_environment(
        &mut command,
        "claude-acp",
        path_env,
    );
    command
        .args(["auth", "status"])
        .env("CLAUDE_CONFIG_DIR", config_dir);
    command
}

/// Measures the folder the app uses, not the user's. `None` when it cannot ask.
pub(crate) fn probe_isolated_logged_out(
    cli: &Path,
    config_dir: &Path,
    path_env: &str,
) -> Option<bool> {
    let stdout = bounded_output(
        isolated_status_command(cli, config_dir, path_env),
        LOGIN_PROBE_TIMEOUT,
    )?;
    // Unparseable is neither logged in nor out.
    serde_json::from_str::<serde_json::Value>(stdout.trim())
        .ok()?
        .get("loggedIn")?
        .as_bool()
        .map(|logged_in| !logged_in)
}

/// `None` outside macOS.
pub(crate) fn shadow_credentials_present(config_dir: &Path) -> Option<bool> {
    #[cfg(target_os = "macos")]
    {
        match look_up(&claude_credentials_service(config_dir)) {
            Lookup::Present => Some(true),
            Lookup::Absent => Some(false),
            Lookup::Unanswered => None,
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = config_dir;
        None
    }
}

/// True only for an explicit `loggedIn: false`; a wrong "dead" would delete a working login.
#[cfg(any(target_os = "macos", test))]
fn claude_status_is_logged_out(stdout: &str) -> bool {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(stdout.trim()) else {
        return false;
    };
    value.get("loggedIn") == Some(&serde_json::Value::Bool(false))
}

pub(crate) fn config_env_for(runtime_id: &str) -> Option<&'static str> {
    isolation_for(runtime_id).map(|s| s.config_env)
}

/// Rejects a runtime without verified isolation even if UI filtering fails; a
/// session mode alone let an Atlas MCP write through unasked.
pub(crate) fn prepare_runtime_isolation(
    runtime_id: &str,
    app_data_dir: &Path,
    home: Option<&Path>,
    cli: Option<&Path>,
    path_env: &str,
) -> Result<(&'static str, PathBuf), String> {
    // Eligibility first: an unmeasured gate must never reach a conversation, even if
    // the app could isolate its config (decision (111)).
    if !chat_eligible(runtime_id) {
        return Err(format!("permission-gate-unsupported:{runtime_id}"));
    }
    let env = config_env_for(runtime_id)
        .ok_or_else(|| format!("permission-gate-unsupported:{runtime_id}"))?;
    let _login = hold_login(runtime_id);
    let dir = prepare_isolated_config(runtime_id, app_data_dir, home, cli, path_env)
        .map_err(|reason| format!("isolation-failed:{reason}"))?;
    Ok((env, dir))
}

fn link_credentials(source: &Path, link: &Path) -> Result<(), String> {
    if let Ok(existing) = std::fs::read_link(link)
        && existing == source
    {
        return Ok(());
    }
    // A broken link leaves login broken with settings that look fine.
    let _ = std::fs::remove_file(link);

    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(source, link)
            .map_err(|err| format!("credentials-link-failed:{err}"))
    }
    #[cfg(windows)]
    {
        // Windows symlinks need a privilege; without one, proceed unlinked rather than
        // copying secrets, and report the reason.
        std::os::windows::fs::symlink_file(source, link)
            .map_err(|err| format!("credentials-link-failed:{err}"))
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = (source, link);
        Err("credentials-link-unsupported".into())
    }
}

#[cfg(test)]
mod tests;
