use std::path::Path;
#[cfg(target_os = "macos")]
use std::path::PathBuf;

#[cfg(target_os = "macos")]
use crate::acp::bounded_command::{bounded_output, bounded_success, KEYCHAIN_PROBE_TIMEOUT};

/// `Claude Code-credentials-<first 8 hex of sha256(config dir)>`; tests pin two measured values.
#[cfg(any(target_os = "macos", test))]
pub(super) fn claude_credentials_service(config_dir: &Path) -> String {
    use sha2::{Digest, Sha256};
    let digest = Sha256::digest(config_dir.to_string_lossy().as_bytes());
    format!(
        "Claude Code-credentials-{}",
        crate::lower_hex::lower_hex(&digest)
            .chars()
            .take(8)
            .collect::<String>()
    )
}

/// The terminal's login item when no `CLAUDE_CONFIG_DIR` is set.
#[cfg(any(target_os = "macos", test))]
const DEFAULT_CLAUDE_CREDENTIALS_SERVICE: &str = "Claude Code-credentials";

/// Where a terminal manager keeps one Claude config folder per profile, each with its own login;
/// a terminal it opens sets `CLAUDE_CONFIG_DIR` to `<profile>/home`, which the app never sees.
#[cfg(any(target_os = "macos", test))]
const TERMINAL_PROFILE_ROOT: &[&str] =
    &["Library", "Application Support", "orca", "claude-profiles"];

/// Bounds the keychain reads one session start may make.
#[cfg(any(target_os = "macos", test))]
const MAX_TERMINAL_PROFILES: usize = 16;

/// `<root>/<profile>/home` folders that exist, sorted so the reads are stable; links are not followed.
#[cfg(any(target_os = "macos", test))]
fn terminal_profile_config_dirs(home: &Path) -> Vec<std::path::PathBuf> {
    let root = TERMINAL_PROFILE_ROOT
        .iter()
        .fold(home.to_path_buf(), |path, part| path.join(part));
    let Ok(entries) = std::fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut dirs: Vec<std::path::PathBuf> = entries
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .map(|entry| entry.path().join("home"))
        .filter(|dir| std::fs::symlink_metadata(dir).is_ok_and(|meta| meta.is_dir()))
        .collect();
    dirs.sort();
    dirs.truncate(MAX_TERMINAL_PROFILES);
    dirs
}

/// Each keychain item a terminal's Claude could sign in with, beside the `.claude.json` that
/// names its account. Not a precedence list; `choose_terminal_credential` decides.
#[cfg(any(target_os = "macos", test))]
fn terminal_login_services(home: &Path) -> Vec<(String, std::path::PathBuf)> {
    let home_document = home.join(".claude.json");
    let mut services = vec![
        (
            DEFAULT_CLAUDE_CREDENTIALS_SERVICE.to_string(),
            home_document.clone(),
        ),
        (
            claude_credentials_service(&home.join(".claude")),
            home_document,
        ),
    ];
    services.extend(terminal_profile_config_dirs(home).into_iter().map(|dir| {
        let document = dir.join(".claude.json");
        (claude_credentials_service(&dir), document)
    }));
    services
}

/// Compared by digest and write time, never by handling the secret again.
#[derive(Debug, Clone, PartialEq, Eq)]
#[cfg(any(target_os = "macos", test))]
struct CredentialCarrier {
    /// Never the secret.
    pub(crate) label: String,
    pub(crate) digest: String,
    /// Sortable UTC `YYYYMMDDhhmmss`; `None` when unknown.
    pub(crate) written: Option<String>,
    /// The account half of the item name decides whether Claude Code reads it; `None` for a file.
    pub(crate) account: Option<String>,
    /// When the login's access token lapses, in Unix milliseconds; `None` when it does not say.
    pub(crate) expires_at_ms: Option<i64>,
}

/// Agreeing carriers name the login. Disagreeing ones are decided by the login that lapses
/// last: a login in use is refreshed, while a status check alone rewrites a dead one's item and
/// makes it look newest. Without every expiry, the newest write decides (UTC stamps); anything
/// else is `None` and nothing is installed.
#[cfg(any(target_os = "macos", test))]
fn choose_terminal_credential(carriers: &[CredentialCarrier]) -> Option<usize> {
    let first = carriers.first()?;
    if carriers
        .iter()
        .all(|carrier| carrier.digest == first.digest)
    {
        return Some(0);
    }
    if carriers
        .iter()
        .all(|carrier| carrier.expires_at_ms.is_some())
    {
        let latest = carriers
            .iter()
            .filter_map(|carrier| carrier.expires_at_ms)
            .max()?;
        let mut lapsing_last = carriers
            .iter()
            .enumerate()
            .filter(|(_, carrier)| carrier.expires_at_ms == Some(latest));
        let (index, winner) = lapsing_last.next()?;
        if !lapsing_last.any(|(_, carrier)| carrier.digest != winner.digest) {
            return Some(index);
        }
    }
    if carriers.iter().any(|carrier| carrier.written.is_none()) {
        return None;
    }
    let newest = carriers
        .iter()
        .filter_map(|carrier| carrier.written.as_deref())
        .max()?;
    let mut latest = carriers
        .iter()
        .enumerate()
        .filter(|(_, carrier)| carrier.written.as_deref() == Some(newest));
    let (index, winner) = latest.next()?;
    if latest.any(|(_, carrier)| carrier.digest != winner.digest) {
        return None;
    }
    Some(index)
}

/// `claudeAiOauth.expiresAt` of a stored login, read in memory and never logged.
#[cfg(any(target_os = "macos", test))]
fn login_expires_at_ms(secret: &str) -> Option<i64> {
    serde_json::from_str::<serde_json::Value>(secret)
        .ok()?
        .get("claudeAiOauth")?
        .get("expiresAt")?
        .as_i64()
}

/// The digest is the only form of the secret compared, logged or kept.
#[cfg(any(target_os = "macos", test))]
fn credential_digest(secret: &str) -> String {
    use sha2::{Digest, Sha256};
    crate::lower_hex::lower_hex(&Sha256::digest(secret.as_bytes()))
}

/// The sortable part is the leading digit run in the last quoted field.
#[cfg(any(target_os = "macos", test))]
fn parse_keychain_written(attributes: &str) -> Option<String> {
    let line = attributes.lines().find(|line| line.contains("\"mdat\""))?;
    let quoted = line.rsplit('"').nth(1)?;
    let stamp: String = quoted.chars().take_while(char::is_ascii_digit).collect();
    (stamp.len() == 14).then_some(stamp)
}

/// The account decides which of several same-service items Claude Code reads.
#[cfg(any(target_os = "macos", test))]
fn parse_keychain_account(attributes: &str) -> Option<String> {
    let line = attributes.lines().find(|line| line.contains("\"acct\""))?;
    let account = line.rsplit('"').nth(1)?.trim();
    (!account.is_empty()).then(|| account.to_string())
}

/// `%Y%m%d%H%M%S` in UTC, the form the keychain's modification date takes.
#[cfg(any(target_os = "macos", test))]
fn compact_utc_stamp(at: time::OffsetDateTime) -> String {
    let at = at.to_offset(time::UtcOffset::UTC);
    format!(
        "{:04}{:02}{:02}{:02}{:02}{:02}",
        at.year(),
        u8::from(at.month()),
        at.day(),
        at.hour(),
        at.minute(),
        at.second()
    )
}

#[cfg(target_os = "macos")]
fn file_written(path: &Path) -> Option<String> {
    let modified = std::fs::metadata(path).ok()?.modified().ok()?;
    Some(compact_utc_stamp(time::OffsetDateTime::from(modified)))
}

#[cfg(any(target_os = "macos", test))]
fn profile_fetched_at(account: Option<&serde_json::Value>) -> Option<i64> {
    account?.get("profileFetchedAt")?.as_i64()
}

/// The account name is a cache refreshed separately on each side, so the terminal's
/// copy travels only when it is not the staler (`profileFetchedAt`).
#[cfg(any(target_os = "macos", test))]
fn merge_oauth_account(
    app_document: Option<serde_json::Value>,
    terminal_document: &serde_json::Value,
) -> Option<serde_json::Value> {
    let account = terminal_document.get("oauthAccount")?.clone();
    let mut document = match app_document {
        Some(serde_json::Value::Object(map)) => serde_json::Value::Object(map),
        _ => serde_json::Value::Object(serde_json::Map::new()),
    };
    let installed = profile_fetched_at(document.get("oauthAccount"));
    if let (Some(installed), Some(arriving)) = (installed, profile_fetched_at(Some(&account))) {
        if installed > arriving {
            return None;
        }
    }
    document
        .as_object_mut()?
        .insert("oauthAccount".to_string(), account);
    Some(document)
}

/// Mirrors the terminal's login into the app-scoped keychain item before every
/// session, because that item shadows the linked file. Failure is silent.
/// The secret rides one `security` argv, as when Claude Code writes the item itself; only its digest is logged.
pub(super) fn mirror_terminal_login(config_dir: &Path, home: &Path) -> bool {
    // A login the person made for this folder is theirs; copying or linking the terminal's over
    // it would undo the sign-in. Reset removes the mark and returns the folder to the mirror.
    if crate::acp::isolation::signed_in_here(config_dir) {
        log::info!("acp login kept: signed in for the app's folder");
        return true;
    }
    #[allow(unused_mut)]
    let mut mirrored = false;
    #[cfg(target_os = "macos")]
    {
        // Only the real home has a terminal login; tests would leave keychain litter.
        if std::env::var_os("HOME").map(PathBuf::from).as_deref() != Some(home) {
            return false;
        }

        let app_service = claude_credentials_service(config_dir);

        // The file counts as a carrier beside the keychain items.
        let mut secrets: Vec<String> = Vec::new();
        let mut carriers: Vec<CredentialCarrier> = Vec::new();
        let mut documents: Vec<PathBuf> = Vec::new();
        for (service, document) in terminal_login_services(home) {
            let mut read = std::process::Command::new("security");
            read.args(["find-generic-password", "-s", &service, "-w"]);
            let Some(secret) = bounded_output(read, KEYCHAIN_PROBE_TIMEOUT) else {
                continue;
            };
            let secret = secret.trim_end_matches(['\n', '\r']).to_string();
            if secret.is_empty() {
                continue;
            }
            let mut show = std::process::Command::new("security");
            show.args(["find-generic-password", "-s", &service]);
            let attributes = bounded_output(show, KEYCHAIN_PROBE_TIMEOUT);
            let written = attributes.as_deref().and_then(parse_keychain_written);
            let account = attributes.as_deref().and_then(parse_keychain_account);
            carriers.push(CredentialCarrier {
                label: service,
                digest: credential_digest(&secret),
                written,
                account,
                expires_at_ms: login_expires_at_ms(&secret),
            });
            secrets.push(secret);
            documents.push(document);
        }
        let terminal_file = home.join(".claude").join(".credentials.json");
        if let Ok(secret) = std::fs::read_to_string(&terminal_file) {
            let secret = secret.trim_end_matches(['\n', '\r']).to_string();
            if !secret.is_empty() {
                carriers.push(CredentialCarrier {
                    label: terminal_file.to_string_lossy().to_string(),
                    digest: credential_digest(&secret),
                    written: file_written(&terminal_file),
                    account: None,
                    expires_at_ms: login_expires_at_ms(&secret),
                });
                secrets.push(secret);
                documents.push(home.join(".claude.json"));
            }
        }

        let chosen_at = choose_terminal_credential(&carriers);
        let chosen = chosen_at.and_then(|at| Some((carriers.get(at)?, secrets.get(at)?)));
        if let Some((carrier, chosen_secret)) = chosen {
            let account = mirror_account(&carriers, home);
            // Skip when identical so a locked keychain is not prompted. Reads are
            // account-qualified, or `security` answers with whichever item it reaches first.
            let mut read_app = std::process::Command::new("security");
            read_app.args([
                "find-generic-password",
                "-s",
                &app_service,
                "-a",
                &account,
                "-w",
            ]);
            let installed = bounded_output(read_app, KEYCHAIN_PROBE_TIMEOUT)
                .map(|secret| credential_digest(secret.trim_end_matches(['\n', '\r'])));
            if installed.as_deref() == Some(carrier.digest.as_str()) {
                log::info!("acp login already matches {}", carrier.label);
                mirrored = true;
            } else {
                let mut write = std::process::Command::new("security");
                write.args([
                    "add-generic-password",
                    "-U",
                    "-s",
                    &app_service,
                    "-a",
                    &account,
                    "-w",
                    chosen_secret,
                ]);
                // Only the exit status proves the write; a false yes would take down the symlink below.
                if bounded_success(write, KEYCHAIN_PROBE_TIMEOUT) {
                    log::info!(
                        "acp login mirrored from {} into the app-scoped keychain item for {account}",
                        carrier.label
                    );
                    mirrored = true;
                } else {
                    log::warn!(
                        "acp login not mirrored: writing the app-scoped keychain item for {account} failed"
                    );
                }
            }
            if mirrored && account != LEGACY_MIRROR_ACCOUNT {
                // The old-account copy is never read and makes unqualified reads ambiguous.
                let _ = std::process::Command::new("security")
                    .args([
                        "delete-generic-password",
                        "-s",
                        &app_service,
                        "-a",
                        LEGACY_MIRROR_ACCOUNT,
                    ])
                    .output();
            }
        } else if !carriers.is_empty() {
            // Never install a guess.
            log::info!(
                "acp login left alone: {} terminal carriers disagree and none is newest",
                carriers.len()
            );
        }

        let terminal_document_path = chosen_at
            .and_then(|at| documents.get(at).cloned())
            .unwrap_or_else(|| home.join(".claude.json"));
        let terminal_document = std::fs::read_to_string(terminal_document_path)
            .ok()
            .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
        if let Some(terminal_document) = terminal_document {
            let app_path = config_dir.join(".claude.json");
            let app_document = std::fs::read_to_string(&app_path)
                .ok()
                .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok());
            if let Some(merged) = merge_oauth_account(app_document, &terminal_document) {
                if let Ok(text) = serde_json::to_string_pretty(&merged) {
                    let _ = ::confined_files::write_file_durably(&app_path, text.as_bytes());
                }
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (config_dir, home);
    }
    mirrored
}

/// Kept only to clear the unread legacy copy.
#[cfg(any(target_os = "macos", test))]
const LEGACY_MIRROR_ACCOUNT: &str = "claude";

/// Claude Code reads the account it writes, the login name; copy it from the
/// carriers, falling back to the home folder name.
#[cfg(any(target_os = "macos", test))]
fn mirror_account(carriers: &[CredentialCarrier], home: &Path) -> String {
    carriers
        .iter()
        .find_map(|carrier| carrier.account.clone())
        .or_else(|| {
            home.file_name()
                .map(|name| name.to_string_lossy().to_string())
        })
        .unwrap_or_else(|| LEGACY_MIRROR_ACCOUNT.to_string())
}

#[cfg(test)]
mod tests;
