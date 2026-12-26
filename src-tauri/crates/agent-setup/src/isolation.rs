mod copied_sign_in;
mod current_login;
mod keychain;
mod login_lock;
mod removal;
mod sign_in;
mod sign_in_question;

#[cfg(target_os = "macos")]
pub use copied_sign_in::end_copy_at_start;
pub use current_login::{ClaudeFolder, CurrentLogin};
pub use keychain::KEYCHAIN_STANDS_IN;
#[cfg(all(target_os = "macos", test))]
pub(crate) use keychain::test_support as test_keychain;
#[cfg(all(test, target_os = "macos"))]
pub(crate) fn test_sign_in_item(config_dir: &Path) -> String {
    keychain::sign_in_items(config_dir).remove(0)
}
pub use login_lock::hold_login;
pub(crate) use removal::{
    KeptSignIn, chatted_before, clear_app_folder, gone, kept_for, remove_tree,
};
pub use removal::{NotRemoved, PASSWORD_DIALOG_TIME};
#[cfg(all(unix, test))]
pub(crate) use sign_in::TEST_ATTEMPTS;
#[cfg(all(unix, any(test, feature = "test-hooks")))]
pub use sign_in::is_running as sign_in_is_running;
pub(crate) use sign_in::{
    SIGN_IN_FOLDER_ENV, is_under_way as sign_in_is_under_way, sign_in_command, signed_in_here,
};
pub use sign_in::{SignInPress, SignInWay, StillRunning, stop_sign_in, stop_sign_in_for};
pub(crate) use sign_in_question::{ANSWER_WAIT, About, ask};
pub use sign_in_question::{StillAsked, hold_questions};

use std::path::{Path, PathBuf};

use confined_files::{FolderFlush, write_file_durably};

/// Whether its permission gate was measured; not the same as `ISOLATION` (decision (111)).
pub(crate) fn chat_eligible(runtime_id: &str) -> bool {
    agent_programs::program_of(runtime_id).is_some()
}

/// Ends a start of the app that a build for tests left behind (`cargo build --all-targets`): it would
/// say that a sign-in is gone while the keychain keeps it.
pub fn refuse_the_keychain_of_a_test() {
    let stands_in = KEYCHAIN_STANDS_IN;
    assert!(
        !stands_in,
        "this build is for tests and asks no keychain: start the app with `pnpm desktop:dev`"
    );
}

/// Only measured executors: guessed env vars or credential files silently break login.
#[derive(Debug, Clone, Copy)]
pub struct IsolationSpec {
    pub id: &'static str,
    pub config_env: &'static str,
    /// Where the tool keeps the folder's sign-in when no keychain does. Codex's is a link to the
    /// terminal's; Claude's is Claude's own.
    pub credentials_file: &'static str,
    pub user_config_dir: &'static str,
    /// The settings file `prepare_isolated_config` writes, whose presence says the folder is prepared.
    pub settings_file: &'static str,
    /// What the agent keeps its conversations in, and lists them from. Remove and Reconnect leave
    /// these and delete everything else, so a file nobody listed here never keeps an account.
    pub chats: &'static [&'static str],
}

impl IsolationSpec {
    pub fn dir(&self, app_data_dir: &Path) -> PathBuf {
        app_data_dir.join("agent-config").join(self.id)
    }

    /// Codex's own terms for a sign-in per folder are unread, so its folder links the terminal's file.
    pub(crate) fn links_terminal_login(&self) -> bool {
        self.id == "codex-acp"
    }

    /// Claude Code on macOS keeps a login in a keychain item named after the folder; Codex keeps
    /// its own in the folder's file.
    #[cfg(target_os = "macos")]
    fn keeps_login_in_keychain(&self) -> bool {
        self.id == "claude-acp"
    }
}

/// Where Claude keeps the chats that its adapter held.
pub fn home_of_adapter_chats(app_data_dir: &Path) -> Option<PathBuf> {
    let of_claude = ISOLATION.iter().find(|spec| spec.id == "claude-acp")?;
    Some(of_claude.dir(app_data_dir))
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

pub fn isolation_for(id: &str) -> Option<&'static IsolationSpec> {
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
pub fn isolated_claude_permissions() -> serde_json::Value {
    let deny = agent_programs::claude_run::secret_files();
    serde_json::json!({ "defaultMode": "default", "allow": [], "deny": deny, "ask": [] })
}

/// Not inherited from `~/.codex/config.toml`. The `ontology-atlas` block gates the vault's own
/// project registration, which a session loads even from an isolated home (decision (111)).
/// Its `command`/`args` are placeholders: codex merges this env into the vault's own entry, and `crates/mcp-server/src/consent/mod.rs` reads the switch.
/// `launch/codex_config.rs` says above it which of the two questions about a write stays.
const ISOLATED_CODEX_CONFIG: &str = r#"approval_policy = "on-request"
sandbox_mode = "read-only"

[mcp_servers.ontology-atlas]
command = "node"
args = []

[mcp_servers.ontology-atlas.env]
OATLAS_WRITE_CONSENT = "on"
"#;

/// Rewrites our settings every time so the gate cannot be left open by an edit. A Codex folder links
/// the terminal's login file instead of copying it; none there means no link. Claude signs in for its
/// folder itself, and what an earlier version copied or linked there ends first.
pub(crate) fn prepare_isolated_config(
    runtime_id: &str,
    app_data_dir: &Path,
    home: Option<&Path>,
) -> Result<PathBuf, String> {
    let (spec, dir) = prepare_folder(
        runtime_id,
        app_data_dir,
        #[cfg(target_os = "macos")]
        super::bounded_command::KEYCHAIN_PROBE_TIMEOUT,
    )?;
    if let Some(home) = home.filter(|_| spec.links_terminal_login()) {
        let source = home.join(spec.user_config_dir).join(spec.credentials_file);
        if source.exists() {
            link_credentials(&source, &dir.join(spec.credentials_file))?;
        }
    }
    Ok(dir)
}

/// The folder for a sign-in the person is about to make in it. They are at the keyboard, so macOS may
/// ask for the password before a sign-in they did not make here goes. `Err` when it stays, and then no
/// sign-in may start over it.
pub(crate) fn prepare_for_sign_in(
    runtime_id: &str,
    app_data_dir: &Path,
) -> Result<PathBuf, String> {
    let (spec, dir) = prepare_folder(
        runtime_id,
        app_data_dir,
        #[cfg(target_os = "macos")]
        PASSWORD_DIALOG_TIME,
    )?;
    if !spec.links_terminal_login() {
        copied_sign_in::end_unmarked(
            &dir,
            #[cfg(target_os = "macos")]
            PASSWORD_DIALOG_TIME,
        )
        .map_err(|kept| kept.to_string())?;
    }
    Ok(dir)
}

/// What a start answers while a copy that must not be used is still in the keychain; the chat then
/// shows its sign-in card, whose press waits for the person's password.
const SIGN_IN_NEEDED: &str = "sign-in-needed";

fn prepare_folder(
    runtime_id: &str,
    app_data_dir: &Path,
    #[cfg(target_os = "macos")] keychain_limit: std::time::Duration,
) -> Result<(&'static IsolationSpec, PathBuf), String> {
    // Unmeasured executors report not isolated: a guessed env var silently breaks login.
    let spec =
        isolation_for(runtime_id).ok_or_else(|| format!("isolation-unsupported:{runtime_id}"))?;

    let dir = spec.dir(app_data_dir);
    std::fs::create_dir_all(&dir).map_err(|err| format!("config-dir-failed:{err}"))?;

    if !spec.links_terminal_login() {
        // Before the settings, whose presence says that an earlier version prepared the folder.
        #[cfg(target_os = "macos")]
        copied_sign_in::end_copy(&dir, keychain_limit)
            .map_err(|kept| format!("{SIGN_IN_NEEDED}:{kept}"))?;
        let file = dir.join(spec.credentials_file);
        if file.is_symlink() {
            std::fs::remove_file(&file).map_err(|err| format!("credentials-link-failed:{err}"))?;
        }
    }

    let settings = if spec.id == "codex-acp" {
        ISOLATED_CODEX_CONFIG.to_owned()
    } else {
        isolated_claude_settings()
    };
    keep_settings(&dir.join(spec.settings_file), &settings)
        .map_err(|err| format!("settings-write-failed:{err}"))?;

    Ok((spec, dir))
}

/// Every conversation with an agent reads this one file, so one that starts must never find it empty or
/// half written: it holds what the agent may not read.
fn keep_settings(file: &Path, settings: &str) -> std::io::Result<()> {
    let is_ours = !file.is_symlink()
        && std::fs::read(file).is_ok_and(|on_disk| on_disk == settings.as_bytes());
    if is_ours {
        return Ok(());
    }
    if let FolderFlush::Failed(error) = write_file_durably(file, settings.as_bytes())? {
        log::warn!("[acp] wrote the agent's settings but could not flush their folder: {error}");
    }
    Ok(())
}

pub(crate) fn config_env_for(runtime_id: &str) -> Option<&'static str> {
    isolation_for(runtime_id).map(|s| s.config_env)
}

/// Rejects a runtime without verified isolation even if UI filtering fails; a
/// session mode alone let an Atlas MCP write through unasked.
pub fn prepare_runtime_isolation(
    runtime_id: &str,
    app_data_dir: &Path,
    home: Option<&Path>,
) -> Result<(&'static str, PathBuf), String> {
    // Eligibility first: an unmeasured gate must never reach a conversation, even if
    // the app could isolate its config (decision (111)).
    if !chat_eligible(runtime_id) {
        return Err(format!("permission-gate-unsupported:{runtime_id}"));
    }
    let env = config_env_for(runtime_id)
        .ok_or_else(|| format!("permission-gate-unsupported:{runtime_id}"))?;
    let _login = hold_login(runtime_id);
    let dir = prepare_isolated_config(runtime_id, app_data_dir, home)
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
