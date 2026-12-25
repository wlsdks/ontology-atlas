use crate::opened_folders::{climbs, is_relative, parts};

/// Folders and files that hold logins, or Git's own store. A search may name any other dot folder.
const CREDENTIAL_NAMES: [&str; 24] = [
    ".git",
    ".ssh",
    ".aws",
    ".gnupg",
    ".env",
    ".npmrc",
    ".netrc",
    ".pypirc",
    ".git-credentials",
    ".htpasswd",
    ".dockercfg",
    ".docker",
    ".kube",
    ".azure",
    ".gcloud",
    ".config",
    ".hg",
    ".svn",
    ".envrc",
    ".dev.vars",
    ".yarnrc.yml",
    ".terraformrc",
    ".my.cnf",
    ".mcp.json",
];

/// Parts of a name that say the file holds a secret, wherever in the name they stand.
pub const SECRET_FRAGMENTS: [&str; 26] = [
    "secret",
    "credential",
    "password",
    "passwd",
    "privatekey",
    "private_key",
    "private-key",
    "apikey",
    "api_key",
    "api-key",
    "serviceaccount",
    "service_account",
    "service-account",
    "id_rsa",
    "id_dsa",
    "id_ecdsa",
    "id_ed25519",
    "tfstate",
    "tfvars",
    "kubeconfig",
    "htpasswd",
    "netrc",
    "npmrc",
    "pgpass",
    "keystore",
    "keychain",
];

/// Whole words of a file's name that say so: `prod.env`, `deploy_key`.
pub const SECRET_WORDS: [&str; 6] = ["env", "token", "tokens", "key", "keys", "private"];

/// Whether a search's file filter stays below its folder and can match no file that holds a secret.
pub(crate) fn is_ordinary_filter(filter: &str) -> bool {
    let lower = filter.to_lowercase();
    is_relative(filter)
        && !climbs(filter)
        && !parts(filter)
            .flat_map(|part| part.split(['{', '}', ',', '(', ')', '|', '!', '[', ']']))
            .any(is_refused_dot_name)
        && !SECRET_FRAGMENTS.iter().any(|part| lower.contains(part))
        && !lower
            .split(|one: char| !one.is_ascii_alphanumeric())
            .any(|word| SECRET_WORDS.contains(&word))
}

/// Git's folder, a credential's name, or a pattern that can match a dot file.
fn is_refused_dot_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.starts_with('.')
        && (lower.contains(['*', '?'])
            || CREDENTIAL_NAMES.contains(&lower.as_str())
            || lower.starts_with(".env")
            || lower.ends_with(".git"))
}
