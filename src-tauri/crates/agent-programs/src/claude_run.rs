//! What the settings file of one run of Claude Code says, so that the run asks where Atlas needs it to. The
//! file goes over the person's own settings, and its lists are added to theirs. By Claude Code's documented
//! order a refusal comes before a question, and a question before what somebody allowed.

use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

/// The tools that write, run a command, or put something out of the computer. Claude Code tells the person at
/// every start of a name it does not know, unless the name has a `*`, so those of newer versions have one.
const ASKS_BEFORE: [&str; 14] = [
    "Bash",
    "Edit",
    "Write",
    "NotebookEdit",
    "WebFetch",
    "mcp__*",
    "Monitor*",
    "PowerShell*",
    "REPL*",
    "Artifact*",
    "CodeHost*",
    "RemoteTrigger*",
    "EnterWorktree*",
    "ExitWorktree*",
];

/// A run asks before every call of a tool that writes, runs a command or belongs to a tool server, whatever
/// the person's own rules allow, and in every mode they can turn it to.
pub fn asks_before_it_acts() -> Map<String, Value> {
    settings(&ASKS_BEFORE, secret_files_refused())
}

/// A run without a tool. It is started without them as well.
pub fn has_no_tool() -> Map<String, Value> {
    settings(&[], vec!["*".to_owned()])
}

/// A run whose commands go without a question in Claude Code's own sandbox ([`sandbox`]). It holds only
/// where no settings file of the person's or the repository's adds to it.
pub fn runs_in_its_sandbox(closed: &[PathBuf]) -> Map<String, Value> {
    let mut settings = asks_before_it_acts();
    settings.insert("sandbox".into(), sandbox(closed));
    settings
}

/// Writes only in the folder the run starts in, never in a folder of `closed`, and reaches no other
/// computer. It must start, or nothing runs.
pub fn sandbox(closed: &[PathBuf]) -> Value {
    json!({
        "enabled": true,
        "failIfUnavailable": true,
        "autoAllowBashIfSandboxed": true,
        "allowUnsandboxedCommands": false,
        "excludedCommands": [],
        "network": { "allowedDomains": [], "strictAllowlist": true },
        "filesystem": { "allowWrite": [], "denyWrite": closed },
    })
}

fn settings(ask: &[&str], deny: Vec<String>) -> Map<String, Value> {
    let permissions = json!({
        "ask": ask,
        "deny": deny,
        "disableBypassPermissionsMode": "disable",
        "disableAutoMode": "disable",
    });
    Map::from_iter([("permissions".to_owned(), permissions)])
}

/// The rule by which Claude Code reads no file below `folder`. None for a name that is no text.
pub fn refuses_to_read_below(folder: &Path) -> Option<String> {
    Some(format!("Read(/{}/**)", folder.to_str()?))
}

/// The rules by which Claude Code reads no secret file, wherever it lies.
pub fn secret_files_refused() -> Vec<String> {
    let patterns = secret_read_patterns().into_iter();
    patterns
        .map(|pattern| format!("Read(//**/{pattern})"))
        .collect()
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

#[cfg(test)]
#[path = "claude_run_tests.rs"]
mod tests;
