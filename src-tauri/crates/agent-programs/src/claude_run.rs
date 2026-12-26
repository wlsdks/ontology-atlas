//! What the settings file of one run of Claude Code says, so that the run asks where Atlas needs it to. The
//! file goes over the person's own settings, and its lists are added to theirs. By Claude Code's documented
//! order a refusal comes before a question, and a question before what somebody allowed.

use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};

/// The tools by which Claude Code changes a file.
const FILE_WRITERS: [&str; 3] = ["Edit", "Write", "NotebookEdit"];
/// What a name in a rule may not hold: there it would stand for other names too.
const OF_A_PATTERN: &[char] = &['*', '?', '[', ']', '{', '}', '(', ')', '!', '\\'];

/// What one run adds to the person's own rules, which stand beside it.
#[derive(Default)]
pub struct AddedRules<'a> {
    pub atlas: Option<ToolsOfAtlas<'a>>,
    /// The code the person connected, by each name it has. The run reads it without a question.
    pub code: &'a [PathBuf],
    /// The sources that quotes are checked against.
    pub sources: Option<Sources<'a>>,
    pub writes: Writes,
    pub each_write: EachWrite,
    /// The other servers the run is handed. Nobody knows which tool of one writes.
    pub other_servers: &'a [&'a str],
}

pub struct ToolsOfAtlas<'a> {
    /// The name its server has in this run alone.
    pub server: &'a str,
    /// Used without a question.
    pub open: &'a [&'a str],
    pub writing: &'a [&'a str],
}

pub struct Sources<'a> {
    pub folder: &'a Path,
    pub is_there: bool,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum Writes {
    #[default]
    WhereTheyMay,
    /// Refused anywhere else.
    InItsFolder,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum EachWrite {
    #[default]
    LeftToClaudeCode,
    Asks,
}

/// A run follows the person's own settings, their mode among them, and asks or lets go beside them only what
/// is named here.
pub fn follows_the_person(added: &AddedRules<'_>) -> Map<String, Value> {
    let mut ask = secret_files();
    let mut allow = Vec::new();
    if let Some(atlas) = &added.atlas {
        let named = |tool: &&str| format!("mcp__{}__{tool}", atlas.server);
        allow.extend(atlas.open.iter().map(named));
        if added.each_write == EachWrite::Asks {
            ask.extend(atlas.writing.iter().map(named));
        }
    }
    if added.each_write == EachWrite::Asks {
        ask.extend(FILE_WRITERS.map(str::to_owned));
        let servers = added.other_servers.iter();
        ask.extend(servers.map(|server| format!("mcp__{}", as_in_a_tool(server))));
    }
    allow.extend(added.code.iter().filter_map(|code| below("Read", code)));
    if let Some(sources) = &added.sources {
        ask.push(below("Edit", sources.folder).unwrap_or_else(|| "Edit".to_owned()));
        if sources.is_there {
            ask.extend(["Bash(rm *)", "Bash(mv *)"].map(str::to_owned));
        }
    }
    let mut permissions = Map::from_iter([
        ("allow".to_owned(), json!(allow)),
        ("ask".to_owned(), json!(ask)),
        ("deny".to_owned(), json!([])),
    ]);
    if added.writes == Writes::InItsFolder {
        permissions.insert("blockWritesOutsideWorkingDirectories".into(), true.into());
    }
    Map::from_iter([("permissions".to_owned(), permissions.into())])
}

/// A run without a tool. It is started without them as well.
pub fn has_no_tool() -> Map<String, Value> {
    Map::from_iter([("permissions".to_owned(), json!({ "deny": ["*"] }))])
}

/// The name of a server as it stands in those of its tools.
fn as_in_a_tool(server: &str) -> String {
    let letters = server.chars();
    letters
        .map(|letter| match letter {
            '-' | '_' => letter,
            _ if letter.is_ascii_alphanumeric() => letter,
            _ => '_',
        })
        .collect()
}

/// None for a folder whose name a rule would read as a pattern, or that is no text.
fn below(tool: &str, folder: &Path) -> Option<String> {
    let folder = folder
        .to_str()
        .filter(|folder| !folder.contains(OF_A_PATTERN))?;
    Some(format!("{tool}(/{}/**)", folder.trim_end_matches('/')))
}

/// The rule by which Claude Code reads no file below `folder`. None for a name that is no text.
pub fn refuses_to_read_below(folder: &Path) -> Option<String> {
    Some(format!("Read(/{}/**)", folder.to_str()?))
}

/// Every secret file, wherever it lies, as a rule of Claude Code names what is read.
pub fn secret_files() -> Vec<String> {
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
