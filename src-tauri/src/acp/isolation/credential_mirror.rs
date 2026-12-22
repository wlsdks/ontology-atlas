use std::path::Path;
#[cfg(target_os = "macos")]
use std::path::PathBuf;

#[cfg(target_os = "macos")]
use super::keychain::{ADD_ITEM, DELETE_ITEM, FIND_ITEM, Lookup, keychain_command, look_up};
#[cfg(target_os = "macos")]
use crate::acp::bounded_command::{KEYCHAIN_PROBE_TIMEOUT, bounded_output, bounded_success};
#[cfg(any(target_os = "macos", test))]
use crate::terminal_profiles::terminal_profile_homes;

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
    services.extend(terminal_profile_homes(home).into_iter().map(|dir| {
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
    if let (Some(installed), Some(arriving)) = (installed, profile_fetched_at(Some(&account)))
        && installed > arriving
    {
        return None;
    }
    document
        .as_object_mut()?
        .insert("oauthAccount".to_string(), account);
    Some(document)
}

/// Whether a session start left the terminal's login in the app's folder.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Mirrored {
    /// The app's keychain item holds it, or the person's own sign-in, which is left alone.
    InKeychain,
    /// The terminal has a login and writing the app's item failed.
    #[cfg(target_os = "macos")]
    WriteFailed,
    /// No terminal login to copy, or several that disagree.
    Nothing,
}

/// The terminal's logins as found, each carrier with the secret and the account document beside it.
#[cfg(target_os = "macos")]
#[derive(Default)]
struct TerminalLogins {
    carriers: Vec<CredentialCarrier>,
    held: Vec<HeldLogin>,
}

#[cfg(target_os = "macos")]
struct HeldLogin {
    secret: String,
    /// The `.claude.json` that names the login's account.
    document: PathBuf,
}

#[cfg(target_os = "macos")]
impl TerminalLogins {
    /// Reads each keychain item a terminal's Claude could use, and its file; nothing is written.
    fn read(home: &Path) -> Self {
        let mut logins = Self::default();
        for (service, document) in terminal_login_services(home) {
            let mut read = keychain_command();
            read.args([FIND_ITEM, "-s", &service, "-w"]);
            let Some(secret) = bounded_output(read, KEYCHAIN_PROBE_TIMEOUT) else {
                continue;
            };
            let mut show = keychain_command();
            show.args([FIND_ITEM, "-s", &service]);
            let attributes = || bounded_output(show, KEYCHAIN_PROBE_TIMEOUT);
            logins.add(&secret, document, |digest, expires_at_ms| {
                let attributes = attributes();
                CredentialCarrier {
                    label: service,
                    digest,
                    written: attributes.as_deref().and_then(parse_keychain_written),
                    account: attributes.as_deref().and_then(parse_keychain_account),
                    expires_at_ms,
                }
            });
        }
        let file = terminal_login_file(home);
        if let Ok(secret) = std::fs::read_to_string(&file) {
            logins.add(
                &secret,
                home.join(".claude.json"),
                |digest, expires_at_ms| CredentialCarrier {
                    label: file.to_string_lossy().to_string(),
                    digest,
                    written: file_written(&file),
                    account: None,
                    expires_at_ms,
                },
            );
        }
        logins
    }

    fn add(
        &mut self,
        secret: &str,
        document: PathBuf,
        carrier: impl FnOnce(String, Option<i64>) -> CredentialCarrier,
    ) {
        let secret = secret.trim_end_matches(['\n', '\r']);
        if secret.is_empty() {
            return;
        }
        self.carriers.push(carrier(
            credential_digest(secret),
            login_expires_at_ms(secret),
        ));
        self.held.push(HeldLogin {
            secret: secret.to_owned(),
            document,
        });
    }

    /// The login a session start copies.
    fn chosen(&self) -> Option<(&CredentialCarrier, &HeldLogin)> {
        let at = choose_terminal_credential(&self.carriers)?;
        self.carriers.get(at).zip(self.held.get(at))
    }
}

fn terminal_login_file(home: &Path) -> std::path::PathBuf {
    home.join(".claude").join(".credentials.json")
}

/// Whether a session start would find the login the terminal's own `claude` uses and copy or link
/// it: its file, or on macOS its keychain item. `None` when the keychain does not answer. Reads
/// only, and never a secret: a terminal signed in some other way (an API key) keeps neither.
#[cfg_attr(
    not(target_os = "macos"),
    expect(
        clippy::unnecessary_wraps,
        reason = "only a keychain can leave the question unanswered"
    )
)]
pub(super) fn terminal_login_is_copyable(home: &Path) -> Option<bool> {
    let in_its_file = terminal_login_file(home).exists();
    #[cfg(target_os = "macos")]
    if !in_its_file {
        let lookups = [
            DEFAULT_CLAUDE_CREDENTIALS_SERVICE,
            &claude_credentials_service(&home.join(".claude")),
        ]
        .map(look_up);
        if lookups.contains(&Lookup::Present) {
            return Some(true);
        }
        if lookups.contains(&Lookup::Unanswered) {
            return None;
        }
    }
    Some(in_its_file)
}

/// Whether the login a session start would copy is a terminal profile's and can still sign in, for
/// a person whose plain terminal is signed out. The login itself says so: asking the profile's
/// `claude` would rewrite the person's own item.
pub(super) fn a_profile_login_would_be_copied(home: &Path) -> bool {
    #[cfg(target_os = "macos")]
    {
        let logins = TerminalLogins::read(home);
        logins.chosen().is_some_and(|(_, login)| {
            login.document != home.join(".claude.json")
                && login_can_sign_in(&login.secret, time::OffsetDateTime::now_utc())
        })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = home;
        false
    }
}

/// An access token that has not lapsed, or one a refresh token can renew.
#[cfg(target_os = "macos")]
fn login_can_sign_in(secret: &str, now: time::OffsetDateTime) -> bool {
    let Ok(login) = serde_json::from_str::<serde_json::Value>(secret) else {
        return false;
    };
    let holds = |token: &str| {
        login
            .get("claudeAiOauth")
            .and_then(|login| login.get(token)?.as_str())
            .is_some_and(|token| !token.is_empty())
    };
    let lapses_later = login_expires_at_ms(secret)
        .is_some_and(|at| i128::from(at) > now.unix_timestamp_nanos() / 1_000_000);
    holds("accessToken") && (lapses_later || holds("refreshToken"))
}

/// Mirrors the terminal's login into the app-scoped keychain item before every
/// session, because that item shadows the linked file. Failure is silent.
/// The secret rides one `security` argv, as when Claude Code writes the item itself; only its digest is logged.
pub(super) fn mirror_terminal_login(config_dir: &Path, home: &Path) -> Mirrored {
    // A login the person made for this folder is theirs; copying or linking the terminal's over
    // it would undo the sign-in. Reset removes the mark and returns the folder to the mirror.
    if crate::acp::isolation::signed_in_here(config_dir) {
        log::info!("acp login kept: signed in for the app's folder");
        return Mirrored::InKeychain;
    }
    #[cfg(target_os = "macos")]
    {
        let logins = TerminalLogins::read(home);
        let chosen = logins.chosen();
        let mirrored = if let Some((carrier, login)) = chosen {
            write_app_item(config_dir, home, &logins.carriers, carrier, &login.secret)
        } else {
            if !logins.carriers.is_empty() {
                // Never install a guess.
                log::info!(
                    "acp login left alone: {} terminal carriers disagree and none is newest",
                    logins.carriers.len()
                );
            }
            Mirrored::Nothing
        };
        let document = chosen.map_or_else(
            || home.join(".claude.json"),
            |(_, login)| login.document.clone(),
        );
        carry_account_name(config_dir, &document);
        mirrored
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = home;
        Mirrored::Nothing
    }
}

/// Writes the chosen login as the app's own item, under the account Claude Code reads.
#[cfg(target_os = "macos")]
fn write_app_item(
    config_dir: &Path,
    home: &Path,
    carriers: &[CredentialCarrier],
    chosen: &CredentialCarrier,
    secret: &str,
) -> Mirrored {
    let app_service = claude_credentials_service(config_dir);
    let account = mirror_account(carriers, home);
    // Skip when identical so a locked keychain is not prompted. Reads are
    // account-qualified, or `security` answers with whichever item it reaches first.
    let mut read_app = keychain_command();
    read_app.args([FIND_ITEM, "-s", &app_service, "-a", &account, "-w"]);
    let installed = bounded_output(read_app, KEYCHAIN_PROBE_TIMEOUT)
        .map(|secret| credential_digest(secret.trim_end_matches(['\n', '\r'])));
    if installed.as_deref() == Some(chosen.digest.as_str()) {
        log::info!("acp login already matches {}", chosen.label);
    } else {
        let mut write = keychain_command();
        write.args([
            ADD_ITEM,
            "-U",
            "-s",
            &app_service,
            "-a",
            &account,
            "-w",
            secret,
        ]);
        // Only the exit status proves the write; a false yes would take down the symlink.
        if !bounded_success(write, KEYCHAIN_PROBE_TIMEOUT) {
            log::warn!(
                "acp login not mirrored: writing the app-scoped keychain item for {account} failed"
            );
            return Mirrored::WriteFailed;
        }
        log::info!(
            "acp login mirrored from {} into the app-scoped keychain item for {account}",
            chosen.label
        );
    }
    if account != LEGACY_MIRROR_ACCOUNT {
        // The old-account copy is never read and makes unqualified reads ambiguous.
        let _ = keychain_command()
            .args([DELETE_ITEM, "-s", &app_service, "-a", LEGACY_MIRROR_ACCOUNT])
            .output();
    }
    Mirrored::InKeychain
}

/// The account's name and plan, which Claude Code shows from the folder's own `.claude.json`.
#[cfg(target_os = "macos")]
fn carry_account_name(config_dir: &Path, terminal_document: &Path) {
    let read = |path: &Path| {
        let text = std::fs::read_to_string(path).ok()?;
        serde_json::from_str::<serde_json::Value>(&text).ok()
    };
    let Some(terminal_document) = read(terminal_document) else {
        return;
    };
    let app_path = config_dir.join(".claude.json");
    if let Some(merged) = merge_oauth_account(read(&app_path), &terminal_document)
        && let Ok(text) = serde_json::to_string_pretty(&merged)
    {
        let _ = ::confined_files::write_file_durably(&app_path, text.as_bytes());
    }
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
