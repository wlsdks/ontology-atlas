// BYOK API keys live in the OS keychain so the WebView never sees them, since
// browser storage is exposed to XSS: the frontend stores a key once, and
// only presence and the last four characters ever come back.

use std::sync::Arc;

use keyring_core::{CredentialStore, Entry};
use serde::Serialize;

use crate::blocking::run_blocking;
use crate::coded_error::coded;

/// Users find the entry under this name in Keychain Access.
pub(crate) const SERVICE: &str = "Ontology Atlas";

/// An allowlist, because the value becomes the keychain account name and a typo
/// would create a ghost entry. A fourth named vendor needs its own non-Bearer
/// auth protocol and evidence of demand; others use the connect-by-address path.
const PROVIDERS: [&str; 3] = ["anthropic", "openai", "gemini"];

pub(crate) fn validate_provider(provider: &str) -> Result<&'static str, String> {
    PROVIDERS
        .iter()
        .find(|known| **known == provider)
        .copied()
        .ok_or_else(|| coded("unsupported-provider", provider))
}

fn entry(provider: &str) -> Result<StoredKey<'static>, String> {
    Ok(StoredKey::new(SERVICE, validate_provider(provider)?))
}

/// One key in the system store, named by service and account. Each operation builds the store
/// and its entry afresh and drops both after: on Linux that is one Secret Service connection per
/// call, so a provider restarted since the last call still answers. No default store is set.
pub(crate) struct StoredKey<'a> {
    service: &'a str,
    account: &'a str,
}

impl<'a> StoredKey<'a> {
    pub(crate) fn new(service: &'a str, account: &'a str) -> Self {
        Self { service, account }
    }

    fn entry(&self) -> keyring_core::Result<Entry> {
        Entry::new_in_store(&key_store()?, self.service, self.account)
    }

    pub(crate) fn get_password(&self) -> keyring_core::Result<String> {
        self.entry()?.get_password()
    }

    pub(crate) fn set_password(&self, secret: &str) -> keyring_core::Result<()> {
        self.entry()?.set_password(secret)
    }

    pub(crate) fn delete_credential(&self) -> keyring_core::Result<()> {
        self.entry()?.delete_credential()
    }
}

/// The system's store. Building it touches no key; on Linux it opens the D-Bus session. A test
/// build compiles this only on Linux, where CI's runtime-worker probe needs the real store.
#[cfg(any(not(test), target_os = "linux"))]
fn system_store() -> keyring_core::Result<Arc<CredentialStore>> {
    #[cfg(target_os = "macos")]
    let store = apple_native_keyring_store::keychain::Store::new()?;
    #[cfg(target_os = "windows")]
    let store = windows_native_keyring_store::Store::new()?;
    #[cfg(target_os = "linux")]
    let store = zbus_secret_service_keyring_store::Store::new()?;
    Ok(store)
}

#[cfg(not(test))]
fn key_store() -> keyring_core::Result<Arc<CredentialStore>> {
    system_store()
}

/// Every key operation in a test build reaches only this in-memory store; no macOS or Windows
/// test build compiles `system_store`, so no test there can touch this machine's keychain.
#[cfg(test)]
fn key_store() -> keyring_core::Result<Arc<CredentialStore>> {
    static MOCK: std::sync::LazyLock<Arc<keyring_core::mock::Store>> =
        std::sync::LazyLock::new(|| {
            keyring_core::mock::Store::new().expect("the mock store always builds")
        });
    Ok(MOCK.clone())
}

/// On Linux the store is the Secret Service, which a session may lack or hold locked; the
/// screen then names the desktop's keyring instead of the macOS Keychain words.
const STORE_IS_SECRET_SERVICE: bool = cfg!(target_os = "linux");

/// A failed delete names where to remove the item by hand: Keychain Access, or a keyring manager.
pub(crate) const CLEAR_FAILED: &str = if STORE_IS_SECRET_SERVICE {
    "keyring-clear-failed"
} else {
    "keychain-clear-failed"
};

/// The coded error for a failed keyring call. Only the failures that mean no store answered
/// become `keyring-unavailable`; every other one keeps the caller's code. An ambiguous match
/// carries no detail: it lists the matching items, which on Linux are D-Bus paths.
pub(crate) fn keyring_failure(code: &'static str, err: &keyring_core::Error) -> String {
    let code = keyring_failure_code(code, err, STORE_IS_SECRET_SERVICE);
    match err {
        keyring_core::Error::Ambiguous(_) => coded(code, ""),
        _ => coded(code, err),
    }
}

fn keyring_failure_code(
    code: &'static str,
    err: &keyring_core::Error,
    secret_service: bool,
) -> &'static str {
    match err {
        keyring_core::Error::NoStorageAccess(_) | keyring_core::Error::PlatformFailure(_)
            if secret_service =>
        {
            "keyring-unavailable"
        }
        _ => code,
    }
}

fn tail4(secret: &str) -> String {
    let skip = secret.chars().count().saturating_sub(4);
    secret.chars().skip(skip).collect()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SecretStatus {
    provider: String,
    stored: bool,
    last4: Option<String>,
}

/// An empty key is rejected; erasing goes through `secret_clear`.
/// Async: a Keychain prompt waits on the person and must not freeze the window.
#[tauri::command]
pub async fn secret_set(provider: String, secret: String) -> Result<SecretStatus, String> {
    run_blocking(move || secret_set_blocking(provider, secret)).await
}

fn secret_set_blocking(provider: String, secret: String) -> Result<SecretStatus, String> {
    let trimmed = secret.trim();
    if trimmed.is_empty() {
        return Err(coded("secret-empty", ""));
    }
    let known = validate_provider(&provider)?;
    entry(&provider)?
        .set_password(trimmed)
        .map_err(|err| keyring_failure("keychain-write-failed", &err))?;
    Ok(SecretStatus {
        provider: known.to_string(),
        stored: true,
        last4: Some(tail4(trimmed)),
    })
}

#[tauri::command(async)]
pub fn secret_status(provider: String) -> Result<SecretStatus, String> {
    crate::blocking::in_place(|| {
        let known = validate_provider(&provider)?;
        match entry(&provider)?.get_password() {
            Ok(secret) => Ok(SecretStatus {
                provider: known.to_string(),
                stored: true,
                last4: Some(tail4(&secret)),
            }),
            // Every keychain error reads as absent: a locked keychain must not block the screen.
            Err(_) => Ok(SecretStatus {
                provider: known.to_string(),
                stored: false,
                last4: None,
            }),
        }
    })
}

/// Not a tauri command, so the key never crosses the IPC boundary.
pub(crate) fn read_secret(provider: &str) -> Result<String, String> {
    let known = validate_provider(provider)?;
    entry(known)?
        .get_password()
        .map_err(|_| coded("secret-missing", ""))
}

/// Absent counts as success, but any other failure is reported: claiming a
/// key was deleted while it remains is worse than an error. Verify with a
/// read-back, not `secret_status`, which demotes a locked keychain to absent.
#[tauri::command]
pub async fn secret_clear(provider: String) -> Result<SecretStatus, String> {
    run_blocking(move || secret_clear_blocking(provider)).await
}

fn secret_clear_blocking(provider: String) -> Result<SecretStatus, String> {
    let known = validate_provider(&provider)?;
    let handle = entry(&provider)?;
    let cleared = SecretStatus {
        provider: known.to_string(),
        stored: false,
        last4: None,
    };
    let deleted = match handle.delete_credential() {
        Ok(()) => Step::Done,
        Err(keyring_core::Error::NoEntry) => Step::Missing,
        Err(_) => Step::Failed,
    };
    let readback = if deleted == Step::Done {
        match handle.get_password() {
            Ok(_) => Step::Done,
            Err(keyring_core::Error::NoEntry) => Step::Missing,
            Err(_) => Step::Failed,
        }
    } else {
        Step::Failed
    };
    if is_cleared(deleted, readback) {
        Ok(cleared)
    } else {
        Err(coded(CLEAR_FAILED, ""))
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Step {
    /// Delete succeeded, or on read-back a value was still read.
    Done,
    Missing,
    /// Failed for another reason, such as a locked keychain: unknown.
    Failed,
}

/// `true` only when certain, because the screen then tells the user it is gone.
pub(crate) fn is_cleared(deleted: Step, readback: Step) -> bool {
    match deleted {
        Step::Missing => true,
        Step::Failed => false,
        Step::Done => match readback {
            Step::Missing => true,
            Step::Done => false,
            // A read-back failing for another reason must not warn on every good delete.
            Step::Failed => true,
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store_error(message: &str) -> Box<dyn std::error::Error + Send + Sync> {
        message.to_string().into()
    }

    #[test]
    fn an_absent_or_locked_secret_service_reads_as_keyring_unavailable() {
        for err in [
            keyring_core::Error::NoStorageAccess(store_error("no secret service")),
            keyring_core::Error::PlatformFailure(store_error("dbus refused")),
        ] {
            assert_eq!(
                keyring_failure_code("keychain-write-failed", &err, true),
                "keyring-unavailable"
            );
        }
    }

    #[test]
    fn other_keyring_failures_keep_the_callers_code() {
        let too_long = keyring_core::Error::TooLong("password".into(), 4096);
        assert_eq!(
            keyring_failure_code("keychain-write-failed", &too_long, true),
            "keychain-write-failed"
        );
        let locked = keyring_core::Error::NoStorageAccess(store_error("locked keychain"));
        assert_eq!(
            keyring_failure_code("keychain-unavailable", &locked, false),
            "keychain-unavailable",
            "the macOS and Windows stores keep their own copy"
        );
    }

    #[test]
    fn the_unavailable_code_carries_the_store_detail() {
        let err =
            keyring_core::Error::NoStorageAccess(store_error("org.freedesktop.secrets missing"));
        let expected = if STORE_IS_SECRET_SERVICE {
            "keyring-unavailable: "
        } else {
            "keychain-write-failed: "
        };
        assert!(keyring_failure("keychain-write-failed", &err).starts_with(expected));
    }

    #[test]
    fn an_ambiguous_match_reaches_the_page_as_its_code_alone() {
        let store = key_store().unwrap();
        let matches = ["one", "two"]
            .map(|account| Entry::new_in_store(&store, SERVICE, account).unwrap())
            .into();
        let shown = keyring_failure(
            "keychain-unavailable",
            &keyring_core::Error::Ambiguous(matches),
        );
        assert_eq!(shown, "keychain-unavailable");
        assert!(!shown.contains("/org/") && !shown.contains("path"));
    }

    /// The real store on a runtime worker, as Tauri runs a key read: a store that starts its own
    /// runtime there panics. CI has no Secret Service, so an error or a missing key is fine. The
    /// account is no person's key, and nothing is written.
    #[cfg(target_os = "linux")]
    #[test]
    fn the_system_store_read_on_a_runtime_worker_never_panics() {
        let read = tauri::async_runtime::spawn(async {
            let store = system_store()?;
            Entry::new_in_store(&store, SERVICE, "runtime-worker-probe")?.get_password()
        });
        let joined = tauri::async_runtime::block_on(read);
        assert!(
            joined.is_ok(),
            "a system store read panicked on a runtime worker"
        );
    }

    /// The next operation on this key fails with `err`, once (the mock store's own switch).
    fn fail_next(service: &str, account: &str, err: keyring_core::Error) {
        let entry = Entry::new_in_store(&key_store().unwrap(), service, account).unwrap();
        let mock: &keyring_core::mock::Cred = entry.as_any().downcast_ref().unwrap();
        mock.set_error(err);
    }

    /// Tauri runs a sync `async` command's body on a runtime worker; a key read there must
    /// return, never panic, or Agents › Models never finishes loading.
    #[test]
    fn reading_a_key_on_a_runtime_worker_never_panics() {
        let read = tauri::async_runtime::spawn(async {
            let status = secret_status("anthropic".into()).map(|status| status.stored);
            let secret = read_secret("anthropic").map(|secret| secret.len());
            (status, secret)
        });
        let joined = tauri::async_runtime::block_on(read);
        assert!(joined.is_ok(), "a key read panicked on a runtime worker");
    }

    #[test]
    fn a_key_saved_shows_its_tail_is_read_back_and_clears_once() {
        let saved = secret_set_blocking("gemini".into(), "  AIza-key-wxyz \n".into()).unwrap();
        assert_eq!(saved.last4.as_deref(), Some("wxyz"));
        assert_eq!(read_secret("gemini").unwrap(), "AIza-key-wxyz");
        let status = tauri::async_runtime::block_on(async {
            tauri::async_runtime::spawn(async { secret_status("gemini".into()) })
                .await
                .unwrap()
        })
        .unwrap();
        assert!(status.stored);
        assert!(!secret_clear_blocking("gemini".into()).unwrap().stored);
        assert_eq!(read_secret("gemini").unwrap_err(), "secret-missing");
        assert!(
            secret_clear_blocking("gemini".into()).is_ok(),
            "clearing an absent key is not an error"
        );
    }

    #[test]
    fn a_refused_delete_is_reported_not_claimed() {
        secret_set_blocking("openai".into(), "sk-openai-1234".into()).unwrap();
        fail_next(
            SERVICE,
            "openai",
            keyring_core::Error::NoStorageAccess(store_error("locked")),
        );
        assert_eq!(
            secret_clear_blocking("openai".into()).unwrap_err(),
            CLEAR_FAILED
        );
        assert_eq!(read_secret("openai").unwrap(), "sk-openai-1234");
        fail_next(
            SERVICE,
            "openai",
            keyring_core::Error::PlatformFailure(store_error("refused")),
        );
        let refused = secret_set_blocking("openai".into(), "sk-new".into()).unwrap_err();
        let code = if STORE_IS_SECRET_SERVICE {
            "keyring-unavailable: "
        } else {
            "keychain-write-failed: "
        };
        assert!(refused.starts_with(code), "{refused}");
    }

    #[test]
    fn clearing_is_only_claimed_when_it_is_certain() {
        assert!(
            !is_cleared(Step::Failed, Step::Failed),
            "a failed delete must not report deleted"
        );
        assert!(
            !is_cleared(Step::Done, Step::Done),
            "still readable means not deleted"
        );
    }

    #[test]
    fn absent_key_still_counts_as_cleared() {
        assert!(is_cleared(Step::Missing, Step::Failed));
        assert!(is_cleared(Step::Missing, Step::Missing));
    }

    #[test]
    fn a_verified_delete_is_cleared() {
        assert!(is_cleared(Step::Done, Step::Missing));
    }

    #[test]
    fn a_successful_delete_survives_an_unreadable_readback() {
        assert!(is_cleared(Step::Done, Step::Failed));
    }

    #[test]
    fn provider_allowlist_rejects_arbitrary_names() {
        assert!(validate_provider("anthropic").is_ok());
        assert!(validate_provider("openai").is_ok());
        assert!(validate_provider("gemini").is_ok());
        for bad in ["", "Anthropic", "anthropic ", "../etc", "Gemini", "google"] {
            assert!(validate_provider(bad).is_err(), "should reject {bad:?}");
        }
    }

    #[test]
    fn the_named_vendor_list_stays_frozen_at_three() {
        assert_eq!(PROVIDERS.len(), 3, "named vendors stay frozen at three");
    }

    #[test]
    fn tail4_never_leaks_more_than_four_characters() {
        assert_eq!(tail4("sk-ant-api03-abcdefgh"), "efgh");
        assert_eq!(tail4("abc"), "abc");
        assert_eq!(tail4(""), "");
        let long = "x".repeat(200);
        assert_eq!(tail4(&long).chars().count(), 4);
    }

    #[test]
    fn tail4_is_safe_on_multibyte_input() {
        // Byte slicing would panic here.
        assert_eq!(tail4("키가한글이면어떡하지"), "어떡하지");
    }

    #[test]
    fn empty_secret_is_rejected_so_saving_cannot_silently_erase() {
        for empty in ["   ", ""] {
            let saved =
                tauri::async_runtime::block_on(secret_set("anthropic".into(), empty.into()));
            assert_eq!(saved.unwrap_err(), "secret-empty");
        }
    }

    #[test]
    fn there_is_no_command_that_returns_the_whole_secret() {
        let source = include_str!("secrets.rs");
        let signatures: Vec<_> = source
            .split_inclusive('\n')
            .scan(0usize, |offset, line| {
                let start = *offset;
                *offset += line.len();
                Some((start, line))
            })
            .filter(|(_, line)| line.trim_start().starts_with("#[tauri::command"))
            .map(|(start, _)| source[start..].split_once('{').unwrap().0)
            .collect();
        for signature in &signatures {
            let compact: String = signature.chars().filter(|c| !c.is_whitespace()).collect();
            assert!(
                compact.ends_with("->Result<SecretStatus,String>"),
                "a command returns a type outside SecretStatus: {signature}"
            );
        }
        assert_eq!(
            signatures.len(),
            3,
            "set, status and clear must be inventoried"
        );
    }
}
