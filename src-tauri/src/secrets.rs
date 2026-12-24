#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]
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

type StoreOpener = fn() -> keyring_core::Result<Arc<CredentialStore>>;

/// One key in the system store, named by service and account. Each operation builds the store
/// and its entry afresh and drops both after: on Linux that is one Secret Service connection per
/// call, so a provider restarted since the last call still answers. No default store is set.
pub(crate) struct StoredKey<'a> {
    service: &'a str,
    account: &'a str,
    store: StoreOpener,
}

impl<'a> StoredKey<'a> {
    pub(crate) fn new(service: &'a str, account: &'a str) -> Self {
        Self {
            service,
            account,
            store: key_store,
        }
    }

    /// The same key in the system's store inside a test build, for the real-store tests alone.
    #[cfg(all(test, any(target_os = "linux", target_os = "windows")))]
    fn in_system_store(service: &'a str, account: &'a str) -> Self {
        Self {
            service,
            account,
            store: system_store,
        }
    }

    fn entry(&self) -> keyring_core::Result<Entry> {
        Entry::new_in_store(&(self.store)()?, self.service, self.account)
    }

    pub(crate) fn get_password(&self) -> keyring_core::Result<String> {
        self.entry()?.get_password()
    }

    pub(crate) fn set_password(&self, secret: &str) -> keyring_core::Result<()> {
        self.entry()?.set_password(secret)
    }

    pub(crate) fn delete_credential(&self) -> keyring_core::Result<()> {
        #[cfg(test)]
        if KEPT_ON_DELETE
            .lock()
            .is_ok_and(|kept| kept.iter().any(|account| account == self.account))
        {
            return Ok(());
        }
        self.entry()?.delete_credential()
    }
}

/// The system's store. Building it touches no key; on Linux it opens the D-Bus session. A test
/// build compiles this only on Linux and Windows, for CI's runtime-worker probe and the
/// real-store tests, which write only when `ATLAS_REAL_KEY_STORE=1`; never on macOS.
#[cfg(any(not(test), target_os = "linux", target_os = "windows"))]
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

#[expect(
    clippy::unnecessary_wraps,
    reason = "its signature matches the functions it stands beside, which can fail"
)]
/// Every key operation in a test build reaches only this in-memory store, unless a real-store
/// test asks for `StoredKey::in_system_store`. No macOS test build compiles `system_store`, so no
/// test there can touch this machine's keychain.
#[cfg(test)]
fn key_store() -> keyring_core::Result<Arc<CredentialStore>> {
    static MOCK: std::sync::LazyLock<Arc<keyring_core::mock::Store>> =
        std::sync::LazyLock::new(|| {
            keyring_core::mock::Store::new().expect("the mock store always builds")
        });
    Ok(MOCK.clone())
}

/// The accounts a test build's store keeps while it answers that it deleted them, for a test of what
/// a person is told of a key that is still there.
#[cfg(test)]
pub(crate) static KEPT_ON_DELETE: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

/// The in-memory store a test build reads, for a test that makes its next read fail.
#[cfg(test)]
pub(crate) fn test_key_store() -> Arc<CredentialStore> {
    key_store().expect("the mock store always builds")
}

/// What each command in `source` answers the page with, spaces left out. Both key files keep one
/// answer, a status that cannot hold a key, and a test of each reads its own file through this. A
/// command is every function under Tauri's attribute, however its path is spelled, with or without
/// arguments of its own.
#[cfg(test)]
pub(crate) fn command_answers(source: &str) -> Vec<String> {
    source
        .split_inclusive('\n')
        .scan(0usize, |offset, line| {
            let start = *offset;
            *offset += line.len();
            Some((start, line))
        })
        .filter(|(_, line)| {
            ["#[tauri::command", "#[::tauri::command", "#[command"]
                .iter()
                .any(|attribute| line.trim_start().starts_with(attribute))
        })
        .map(|(start, _)| {
            let signature = source[start..].split_once('{').expect("a command's body").0;
            let answer = signature.rsplit_once("->").map_or("", |(_, answer)| answer);
            answer.split_whitespace().collect()
        })
        .collect()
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

/// Why a key store answered a read with no key, when the answer is not "no item": only `NoEntry`
/// means no key is saved, so only it may be told as missing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum StoreFailure {
    /// The person denied access, or closed the store's prompt.
    Refused,
    /// The store is locked, or no store answered.
    Locked,
    /// Any other failure: the key may be saved, and the store did not say why it gave none.
    Unreadable,
}

/// `None` when the store has no item under the name; otherwise why it gave none.
pub(crate) fn store_failure(err: &keyring_core::Error) -> Option<StoreFailure> {
    match err {
        keyring_core::Error::NoEntry => None,
        keyring_core::Error::NoStorageAccess(platform) => {
            Some(platform_answer(platform).unwrap_or(StoreFailure::Locked))
        }
        keyring_core::Error::PlatformFailure(platform) => {
            Some(
                platform_answer(platform).unwrap_or(if STORE_IS_SECRET_SERVICE {
                    // No Secret Service answered on the session bus.
                    StoreFailure::Locked
                } else {
                    StoreFailure::Unreadable
                }),
            )
        }
        _ => Some(StoreFailure::Unreadable),
    }
}

/// The store's own reason, where its error names one. The stores box their native errors and this
/// crate links none of their types, so the reason is read from the box's debug form: the macOS
/// store's is `Error { code: <OSStatus>, .. }`, the Secret Service's the variant's name. A form
/// not recognised answers `None` and keeps the variant's outcome, never "missing".
fn platform_answer(platform: &keyring_core::error::PlatformError) -> Option<StoreFailure> {
    let shown = format!("{platform:?}");
    match shown.as_str() {
        "Prompt" | "PromptDisconnected" => return Some(StoreFailure::Refused),
        "Locked" => return Some(StoreFailure::Locked),
        _ => {}
    }
    let status: i32 = shown
        .strip_prefix("Error { code")?
        .strip_prefix(": ")?
        .split([',', ' '])
        .next()?
        .parse()
        .ok()?;
    match status {
        // errSecUserCanceled: a prompt closed, the unlock prompt included; errSecAuthFailed: a
        // wrong password or a denied access prompt; wrPermErr and errSecInvalidOwnerEdit: the
        // item's access list leaves Atlas out.
        -128 | -25293 | -61 | -25244 => Some(StoreFailure::Refused),
        // errSecInteractionNotAllowed: locked, and no prompt may be shown.
        -25308 => Some(StoreFailure::Locked),
        _ => None,
    }
}

impl StoreFailure {
    fn code(self) -> &'static str {
        match self {
            Self::Refused => "key-refused",
            Self::Locked => "key-store-locked",
            Self::Unreadable => "key-unreadable",
        }
    }
}

/// The coded error of a key read that gave no key: the caller's own `missing` when the store has
/// no item, else the store's failure. `detail` names what was read, never the key or a path.
pub(crate) fn key_read_error(
    err: &keyring_core::Error,
    detail: &str,
    missing: impl FnOnce() -> String,
) -> String {
    match store_failure(err) {
        None => missing(),
        Some(failure) => store_failure_error(failure, detail),
    }
}

/// The coded error of one store failure.
pub(crate) fn store_failure_error(failure: StoreFailure, detail: &str) -> String {
    coded(failure.code(), detail)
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
        .map_err(|err| key_read_error(&err, "", || coded("secret-missing", "")))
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
            Step::Done => false,
            // A read-back failing for another reason must not warn on every good delete.
            Step::Missing | Step::Failed => true,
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
    /// runtime there panics. CI runs it once without a Secret Service and once with one
    /// (`check-rust-linux` in `windows-beta-check.yml`), so an error or a missing key is fine. The account is no person's key,
    /// and nothing is written.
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

    /// Stand-ins for the stores' boxed native errors, with the same debug forms: the macOS
    /// store's `Error { code: <OSStatus>, .. }` and the Secret Service's bare variant names.
    #[derive(Debug)]
    struct Error {
        code: i32,
    }
    #[derive(Debug)]
    enum SecretServiceFault {
        Prompt,
        Locked,
        Bus,
    }
    impl std::fmt::Display for Error {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            write!(f, "status {}", self.code)
        }
    }
    impl std::error::Error for Error {}
    impl std::fmt::Display for SecretServiceFault {
        fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            write!(f, "{self:?}")
        }
    }
    impl std::error::Error for SecretServiceFault {}

    #[test]
    fn only_no_item_reads_as_missing_and_each_other_answer_has_its_outcome() {
        use StoreFailure::{Locked, Refused, Unreadable};
        let platform = |code: i32| keyring_core::Error::PlatformFailure(Box::new(Error { code }));
        let no_access = |code: i32| keyring_core::Error::NoStorageAccess(Box::new(Error { code }));
        let other = if STORE_IS_SECRET_SERVICE {
            Locked
        } else {
            Unreadable
        };
        for (err, expected) in [
            (keyring_core::Error::NoEntry, None),
            (platform(-128), Some(Refused)),
            (platform(-25293), Some(Refused)),
            (no_access(-61), Some(Refused)),
            (no_access(-25244), Some(Refused)),
            (platform(-25308), Some(Locked)),
            (no_access(-25294), Some(Locked)),
            (platform(-25299), Some(other)),
            (
                keyring_core::Error::NoStorageAccess(Box::new(SecretServiceFault::Prompt)),
                Some(Refused),
            ),
            (
                keyring_core::Error::NoStorageAccess(Box::new(SecretServiceFault::Locked)),
                Some(Locked),
            ),
            (
                keyring_core::Error::PlatformFailure(Box::new(SecretServiceFault::Bus)),
                Some(other),
            ),
            (
                keyring_core::Error::PlatformFailure(store_error("Windows error code 5")),
                Some(other),
            ),
            (
                keyring_core::Error::BadEncoding(vec![0xff]),
                Some(Unreadable),
            ),
            (
                keyring_core::Error::Invalid("service".into(), "empty".into()),
                Some(Unreadable),
            ),
        ] {
            assert_eq!(store_failure(&err), expected, "{err:?}");
        }
    }

    #[test]
    fn each_outcome_has_its_own_code_and_names_only_what_was_read() {
        let missing = || coded("secret-missing", "");
        let refused = keyring_core::Error::PlatformFailure(Box::new(Error { code: -128 }));
        let locked = keyring_core::Error::PlatformFailure(Box::new(Error { code: -25308 }));
        let other = keyring_core::Error::BadEncoding(b"sk-secret".to_vec());
        assert_eq!(
            key_read_error(&keyring_core::Error::NoEntry, "Jev", missing),
            "secret-missing"
        );
        assert_eq!(key_read_error(&refused, "Jev", missing), "key-refused: Jev");
        assert_eq!(key_read_error(&locked, "", missing), "key-store-locked");
        let unreadable = key_read_error(&other, "", missing);
        assert_eq!(unreadable, "key-unreadable");
        assert!(!unreadable.contains("sk-secret"));
    }

    /// A saved key behind a locked or refusing store is not "no key saved": the person would
    /// re-enter a key that exists.
    #[test]
    fn a_key_the_store_will_not_give_is_never_told_as_missing() {
        secret_set_blocking("anthropic".into(), "sk-ant-saved-1234".into()).unwrap();
        for (err, code) in [
            (
                keyring_core::Error::NoStorageAccess(store_error("locked")),
                "key-store-locked",
            ),
            (
                keyring_core::Error::BadEncoding(vec![0xff]),
                "key-unreadable",
            ),
        ] {
            fail_next(SERVICE, "anthropic", err);
            let told = read_secret("anthropic").unwrap_err();
            assert!(told.starts_with(code), "{told}");
        }
        assert_eq!(read_secret("anthropic").unwrap(), "sk-ant-saved-1234");
        secret_clear_blocking("anthropic".into()).unwrap();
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
        assert_eq!(
            command_answers(include_str!("secrets.rs")),
            ["Result<SecretStatus,String>"; 3],
            "set, status and clear answer with a status alone"
        );
    }
}

/// The app's key path against this computer's real store, on Linux (the Secret Service) and
/// Windows (the Credential Manager): a key saved, read back and deleted, and an item written the
/// way keyring 3.6.3 wrote it before the move to keyring-core, which must be read, updated in
/// place and deleted. The old item is written with the system's own tool, never with keyring 3.
/// They write only under `PROBE_SERVICE`, which no person's key uses, and only when
/// `ATLAS_REAL_KEY_STORE=1`, which a step of each of the two jobs in
/// `windows-beta-check.yml` sets; without it each prints why it skipped. Each prints a `ran` line the step counts.
#[cfg(all(test, any(target_os = "linux", target_os = "windows")))]
mod real_key_store {
    use super::*;

    const SWITCH: &str = "ATLAS_REAL_KEY_STORE";
    const PROBE_SERVICE: &str = "ontology-atlas-ci-probe";

    /// The probe items a system tool lists for one service and account.
    struct Listing {
        count: usize,
        text: String,
    }

    fn may_write(test: &str) -> bool {
        if std::env::var(SWITCH).as_deref() == Ok("1") {
            let vendor = system_store()
                .map_or_else(|err| format!("no store ({err})"), |store| store.vendor());
            println!("real key store: ran {test} against {vendor}");
            true
        } else {
            println!(
                "real key store: skipped {test}: {SWITCH}=1 lets it write a probe key in this computer's store"
            );
            false
        }
    }

    fn listed(service: &str, account: &str) -> Listing {
        let listing = system_tool::items(service, account);
        println!("{} probe item(s):\n{}", listing.count, listing.text);
        listing
    }

    fn read(key: &StoredKey<'_>) -> Result<String, String> {
        key.get_password().map_err(|err| format!("{err:?}"))
    }

    /// Removes what an earlier, interrupted run may have left.
    fn clear(key: &StoredKey<'_>) {
        let cleared = key.delete_credential();
        assert!(
            matches!(cleared, Ok(()) | Err(keyring_core::Error::NoEntry)),
            "the probe key could not be cleared before the test: {cleared:?}"
        );
    }

    #[test]
    fn a_key_saved_through_the_app_reads_back_and_deletes() {
        const ACCOUNT: &str = "round-trip";
        const SECRET: &str = "probe-secret-round-trip";
        if !may_write("a_key_saved_through_the_app_reads_back_and_deletes") {
            return;
        }
        clear(&StoredKey::in_system_store(PROBE_SERVICE, ACCOUNT));
        // On a runtime worker, as Tauri runs a key command.
        let worker = tauri::async_runtime::spawn(async {
            let key = StoredKey::in_system_store(PROBE_SERVICE, ACCOUNT);
            let saved = key.set_password(SECRET).map_err(|err| format!("{err:?}"));
            let items_after_save = listed(PROBE_SERVICE, ACCOUNT).count;
            let read_back = read(&key);
            let deleted = key.delete_credential().map_err(|err| format!("{err:?}"));
            let read_after_delete = key.get_password();
            (
                saved,
                items_after_save,
                read_back,
                deleted,
                read_after_delete,
            )
        });
        let (saved, items_after_save, read_back, deleted, read_after_delete) =
            tauri::async_runtime::block_on(worker).expect("a key-store call panicked on a worker");
        assert_eq!(saved, Ok(()), "the app could not save a key");
        assert_eq!(
            items_after_save, 1,
            "the saved key is not one item in the store"
        );
        assert_eq!(
            read_back.as_deref(),
            Ok(SECRET),
            "the saved key read back differently"
        );
        assert_eq!(deleted, Ok(()), "the app could not delete the key");
        assert!(
            matches!(read_after_delete, Err(keyring_core::Error::NoEntry)),
            "a deleted key did not read as missing: {read_after_delete:?}"
        );
        assert_eq!(
            listed(PROBE_SERVICE, ACCOUNT).count,
            0,
            "the store still lists the key"
        );
    }

    #[test]
    fn a_key_keyring_3_wrote_is_read_updated_in_place_and_deleted() {
        const ACCOUNT: &str = "continuity";
        const OLD_SECRET: &str = "probe-secret-written-by-keyring-3";
        const NEW_SECRET: &str = "probe-secret-updated-by-keyring-core";
        if !may_write("a_key_keyring_3_wrote_is_read_updated_in_place_and_deleted") {
            return;
        }
        let key = StoredKey::in_system_store(PROBE_SERVICE, ACCOUNT);
        clear(&key);
        assert_eq!(
            listed(PROBE_SERVICE, ACCOUNT).count,
            0,
            "a probe item is left over"
        );

        system_tool::write_keyring_3_item(PROBE_SERVICE, ACCOUNT, OLD_SECRET);
        assert_eq!(
            listed(PROBE_SERVICE, ACCOUNT).count,
            1,
            "the system tool did not write one old-format item"
        );
        assert_eq!(
            read(&key).as_deref(),
            Ok(OLD_SECRET),
            "the app did not read the key keyring 3.6.3 wrote"
        );

        key.set_password(NEW_SECRET)
            .expect("the app could not update the key keyring 3.6.3 wrote");
        let updated = listed(PROBE_SERVICE, ACCOUNT);
        assert_eq!(
            updated.count, 1,
            "updating the old key left two items, not one"
        );
        // Only keyring 3 wrote `application = rust-keyring`; keyring-core never does, so the item
        // still carrying it is the old one, updated, not a new one beside a deleted one.
        #[cfg(target_os = "linux")]
        assert!(
            updated.text.contains("rust-keyring"),
            "the old item was replaced, not updated in place"
        );
        assert_eq!(
            read(&key).as_deref(),
            Ok(NEW_SECRET),
            "the updated key read back differently"
        );

        key.delete_credential()
            .expect("the app could not delete the key keyring 3.6.3 wrote");
        assert_eq!(
            listed(PROBE_SERVICE, ACCOUNT).count,
            0,
            "the old key is still listed"
        );
        let gone = key.get_password();
        assert!(
            matches!(gone, Err(keyring_core::Error::NoEntry)),
            "the deleted old key did not read as missing: {gone:?}"
        );
    }

    /// libsecret's `secret-tool`, in the default collection as keyring 3.6.3 used it.
    #[cfg(target_os = "linux")]
    mod system_tool {
        use std::io::Write;
        use std::process::{Command, Stdio};

        use super::Listing;

        /// keyring 3.6.3's item (`secret_service.rs`, `SsCredential::new_with_target(None, ..)`
        /// and `set_secret`): created in the default collection with the attributes `service`,
        /// `username`, `target = default` and `application = rust-keyring`, and the label
        /// `{user}@{service}:{target} (keyring v3.6.3)`. `secret-tool store` reads the secret from
        /// standard input and stores into the default collection.
        pub(super) fn write_keyring_3_item(service: &str, account: &str, secret: &str) {
            let label = format!("--label={account}@{service}:default (keyring v3.6.3)");
            let mut child = Command::new("secret-tool")
                .args([
                    "store",
                    label.as_str(),
                    "service",
                    service,
                    "username",
                    account,
                    "target",
                    "default",
                    "application",
                    "rust-keyring",
                ])
                .stdin(Stdio::piped())
                .spawn()
                .expect("secret-tool did not start (libsecret-tools)");
            child
                .stdin
                .take()
                .expect("secret-tool's input is piped")
                .write_all(secret.as_bytes())
                .expect("secret-tool did not take the secret");
            let status = child.wait().expect("secret-tool did not end");
            assert!(status.success(), "secret-tool store failed: {status}");
        }

        /// Every item with this service and account, in every collection: `secret-tool search
        /// --all` opens each with its D-Bus path in brackets.
        pub(super) fn items(service: &str, account: &str) -> Listing {
            let output = Command::new("secret-tool")
                .args(["search", "--all", "service", service, "username", account])
                .output()
                .expect("secret-tool did not start (libsecret-tools)");
            let text = format!(
                "{}{}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
            let count = text.lines().filter(|line| line.starts_with("[/")).count();
            Listing { count, text }
        }
    }

    /// Windows PowerShell calling `CredWriteW`, and `cmdkey /list`.
    #[cfg(target_os = "windows")]
    mod system_tool {
        use std::process::Command;

        use super::Listing;

        /// keyring 3.6.3's item (`windows.rs`, `WinCredential::new_with_target(None, ..)`,
        /// `set_password` and `save_credential`): a generic credential (type 1) named
        /// `{user}.{service}`, user name the account, comment `keyring v3.6.3`, an empty target
        /// alias, no attributes, Enterprise persistence (3), and the password as UTF-16LE bytes,
        /// which .NET's `Encoding.Unicode` is.
        const WRITE_KEYRING_3_ITEM: &str = r#"$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class Keyring3Probe {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct Credential {
        public uint Flags;
        public uint Type;
        public string TargetName;
        public string Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist;
        public uint AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias;
        public string UserName;
    }
    [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredWrite(ref Credential credential, uint flags);
    public static int Write(string target, string user, string comment, string secret) {
        byte[] blob = System.Text.Encoding.Unicode.GetBytes(secret);
        IntPtr buffer = Marshal.AllocHGlobal(blob.Length);
        try {
            Marshal.Copy(blob, 0, buffer, blob.Length);
            Credential credential = new Credential();
            credential.Flags = 0;
            credential.Type = 1;
            credential.TargetName = target;
            credential.Comment = comment;
            credential.CredentialBlobSize = (uint)blob.Length;
            credential.CredentialBlob = buffer;
            credential.Persist = 3;
            credential.AttributeCount = 0;
            credential.Attributes = IntPtr.Zero;
            credential.TargetAlias = "";
            credential.UserName = user;
            return CredWrite(ref credential, 0) ? 0 : Marshal.GetLastWin32Error();
        } finally {
            Marshal.FreeHGlobal(buffer);
        }
    }
}
'@
$code = [Keyring3Probe]::Write($env:PROBE_TARGET, $env:PROBE_USER, $env:PROBE_COMMENT, $env:PROBE_SECRET)
if ($code -ne 0) { [Console]::Error.WriteLine("CredWriteW failed with Windows error $code"); exit 1 }
"#;

        pub(super) fn write_keyring_3_item(service: &str, account: &str, secret: &str) {
            let script = std::env::temp_dir().join(format!(
                "ontology-atlas-keyring-3-probe-{}.ps1",
                std::process::id()
            ));
            std::fs::write(&script, WRITE_KEYRING_3_ITEM)
                .expect("the probe script was not written");
            let status = Command::new("powershell.exe")
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                ])
                .arg(&script)
                .env("PROBE_TARGET", format!("{account}.{service}"))
                .env("PROBE_USER", account)
                .env("PROBE_COMMENT", "keyring v3.6.3")
                .env("PROBE_SECRET", secret)
                .status();
            let _ = std::fs::remove_file(&script);
            let status = status.expect("powershell.exe did not start");
            assert!(
                status.success(),
                "writing the keyring 3.6.3 item failed: {status}"
            );
        }

        /// The `cmdkey /list` lines naming this credential: its target name is the last word,
        /// after `target=` for a generic credential. Only those lines are kept, so the run never
        /// prints another credential's name.
        pub(super) fn items(service: &str, account: &str) -> Listing {
            let target = format!("{account}.{service}");
            let output = Command::new("cmdkey")
                .arg("/list")
                .output()
                .expect("cmdkey did not start");
            let listing = String::from_utf8_lossy(&output.stdout);
            let lines: Vec<&str> = listing
                .lines()
                .map(str::trim)
                .filter(|line| {
                    line.ends_with(&format!("={target}")) || line.ends_with(&format!(" {target}"))
                })
                .collect();
            Listing {
                count: lines.len(),
                text: lines.join("\n"),
            }
        }
    }
}
