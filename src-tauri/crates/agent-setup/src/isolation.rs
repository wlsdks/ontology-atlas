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

use super::registry::chat_eligible;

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
    for extension in ["txt", "csv", "json", "y*ml", "ini"] {
        patterns.extend(name_match::secret_word_patterns(extension));
    }
    patterns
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
